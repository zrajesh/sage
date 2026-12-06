"use client";
/**
 * "Research a purchase" dialog (design 04, section 13a; SHOP-1, SHOP-6). Responsibility: take what
 * the owner wants, a budget in rupees, must-haves, stores to include and the collection for the
 * report, show the search-credit estimate before anything starts, then start one run and point to
 * its progress. Public: ShoppingStartDialog.
 */
import { useRouter } from "next/navigation";
import { useCallback, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, TextInput, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MAX_SHOPPING_REQUEST_LENGTH, type StartShoppingInput } from "@/contracts/shopping";
import { fetchCollections } from "@/features/knowledge/api";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { fetchShoppingEstimate, startShopping } from "./api";
import { estimateLine, splitList } from "./format";
import { bodyOf, DEFAULT_COLLECTION, EMPTY_FORM, type Errors, type Form } from "./form";

type Props = { open: boolean; onClose: () => void };

function EstimateText() {
  const { view } = useLoad(fetchShoppingEstimate);
  const estimate = loadedValue(view);
  const text =
    estimate !== undefined
      ? estimateLine(estimate)
      : view.kind === "failed"
        ? "The estimate is not available right now."
        : "Estimating…";
  return (
    <p aria-live="polite" className="text-sm text-muted">
      {text}
    </p>
  );
}

function useCollectionOptions(open: boolean) {
  const load = useCallback(() => fetchCollections(), []);
  const { view } = useLoad(load, 0, open);
  const collections = loadedValue(view) ?? [];
  return [
    { value: DEFAULT_COLLECTION, label: "Research reports" },
    ...collections
      .filter(({ name }) => name !== "Research reports")
      .map(({ id, name }) => ({ value: id, label: name })),
  ];
}

function useStart(onClose: () => void) {
  const router = useRouter();
  const toast = useToast();
  const [isStarting, setIsStarting] = useState(false);
  const [failure, setFailure] = useState("");
  // One key per dialog opening: a double submit or a retry after a lost answer starts one run.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const start = async (body: StartShoppingInput) => {
    setIsStarting(true);
    setFailure("");
    const outcome = await startShopping(body, key);
    setIsStarting(false);
    if (outcome.kind === "failed") {
      const { message } = outcome;
      setFailure(message);
      return;
    }
    const { id } = outcome;
    const href = `/knowledge/shopping/${id}`;
    setKey(crypto.randomUUID());
    onClose();
    toast({
      title: "Shopping research started",
      tone: "success",
      description: "Sage compares and never buys.",
      action: {
        label: "View progress",
        run: () => {
          router.push(href);
        },
      },
    });
  };
  return { start, isStarting, failure, setFailure };
}

const errorProps = (id: string, error: string | undefined) =>
  error === undefined ? { invalid: false } : { invalid: true, "aria-describedby": `${id}-message` };

function ListFields(props: { form: Form; errors: Errors; onChange: (form: Form) => void }) {
  const { form, errors, onChange } = props;
  const { mustHaves, stores } = form;
  const { mustHaves: mustError, stores: storesError } = errors;
  const mustId = useId();
  const storesId = useId();
  const chips = splitList(mustHaves);
  return (
    <>
      <Field
        id={mustId}
        label="Must-haves"
        optional
        help="Separate with commas."
        {...(mustError === undefined ? {} : { error: mustError })}
      >
        <TextInput
          id={mustId}
          value={mustHaves}
          placeholder="long battery, wireless charging"
          {...errorProps(mustId, mustError)}
          onChange={(event) => {
            onChange({ ...form, mustHaves: event.target.value });
          }}
        />
      </Field>
      {chips.length === 0 ? null : (
        <ul aria-label="Must-haves" className="-mt-2 flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <li key={chip} className="max-w-full break-words">
              <Badge>{chip}</Badge>
            </li>
          ))}
        </ul>
      )}
      <Field
        id={storesId}
        label="Stores to include"
        optional
        help="Store web addresses, separated with commas. Leave empty for any store."
        {...(storesError === undefined ? {} : { error: storesError })}
      >
        <TextInput
          id={storesId}
          value={stores}
          inputMode="url"
          placeholder="shop.example"
          {...errorProps(storesId, storesError)}
          onChange={(event) => {
            onChange({ ...form, stores: event.target.value });
          }}
        />
      </Field>
    </>
  );
}

function ShoppingFields(props: {
  open: boolean;
  form: Form;
  errors: Errors;
  onChange: (form: Form) => void;
}) {
  const { open, form, errors, onChange } = props;
  const { request, budget, collection } = form;
  const { request: requestError, budget: budgetError } = errors;
  const requestId = useId();
  const budgetId = useId();
  const collectionId = useId();
  const collections = useCollectionOptions(open);
  return (
    <>
      <Field
        id={requestId}
        label="What you want"
        {...(requestError === undefined ? {} : { error: requestError })}
      >
        <Textarea
          id={requestId}
          value={request}
          rows={2}
          maxLength={MAX_SHOPPING_REQUEST_LENGTH}
          placeholder="Noise-cancelling earbuds"
          {...errorProps(requestId, requestError)}
          onChange={(event) => {
            onChange({ ...form, request: event.target.value });
          }}
        />
      </Field>
      <Field
        id={budgetId}
        label="Budget (₹)"
        optional
        {...(budgetError === undefined ? {} : { error: budgetError })}
      >
        <TextInput
          id={budgetId}
          value={budget}
          inputMode="decimal"
          placeholder="10,000"
          {...errorProps(budgetId, budgetError)}
          onChange={(event) => {
            onChange({ ...form, budget: event.target.value });
          }}
        />
      </Field>
      <ListFields form={form} errors={errors} onChange={onChange} />
      <Field id={collectionId} label="Save to collection">
        <Select
          id={collectionId}
          value={collection}
          options={collections}
          onChange={(value) => {
            onChange({ ...form, collection: value });
          }}
          className="w-full"
        />
      </Field>
    </>
  );
}

export function ShoppingStartDialog({ open, onClose }: Props) {
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [errors, setErrors] = useState<Errors>({});
  const { start, isStarting, failure, setFailure } = useStart(onClose);
  const close = () => {
    setErrors({});
    setFailure("");
    onClose();
  };
  const submit = () => {
    const { body, errors: found } = bodyOf(form);
    setErrors(found);
    if (body !== undefined) void start(body);
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      isDismissible={!isStarting}
      isFullScreenOnPhone
      title="Research a purchase"
      description="Sage reads store and review pages and compares products with sources. It never buys."
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ShoppingFields
          open={open}
          form={form}
          errors={errors}
          onChange={(next) => {
            setForm(next);
            setErrors({});
          }}
        />
        {open ? <EstimateText /> : null}
        {failure === "" ? null : (
          <p role="alert" className="text-sm text-danger">
            {failure}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={close} disabled={isStarting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isStarting}>
            Start research
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
