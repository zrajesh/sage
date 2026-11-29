/**
 * Form field (design 02, section 2). Responsibility: label, help and error wiring for inputs.
 * Public: Field, TextInput, Textarea. The error replaces the help text and is announced.
 */
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

type FieldProps = {
  id: string;
  label: string;
  help?: string;
  error?: string;
  optional?: boolean;
  children: ReactNode;
};

export function Field({ id, label, help, error, optional = false, children }: FieldProps) {
  const hasError = error !== undefined;
  return (
    <div className="flex flex-col gap-1">
      {/* The id association is the accessible link; nesting would break the layout. */}
      {/* eslint-disable-next-line jsx-a11y/label-has-for */}
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
        {optional ? <span className="font-normal text-muted"> (optional)</span> : null}
      </label>
      {children}
      {hasError ? (
        <p id={`${id}-message`} role="alert" className="text-sm text-danger-soft-fg">
          {error}
        </p>
      ) : null}
      {!hasError && help !== undefined ? (
        <p id={`${id}-message`} className="text-sm text-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}

const CONTROL =
  "w-full rounded-sm border bg-surface px-3 text-base text-text placeholder:text-subtle " +
  "hover:border-text-muted disabled:opacity-50";

type InputProps = InputHTMLAttributes<HTMLInputElement> & { id: string; invalid?: boolean };

export function TextInput({ invalid = false, className, ...rest }: InputProps) {
  return (
    <input
      {...rest}
      aria-invalid={invalid || undefined}
      aria-describedby={`${rest.id}-message`}
      className={`${CONTROL} h-8 [@media(pointer:coarse)]:h-[44px] ${invalid ? "border-danger" : "border-border-strong"} ${className ?? ""}`}
    />
  );
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  id: string;
  invalid?: boolean;
};

export function Textarea({ invalid = false, className, ...rest }: TextareaProps) {
  return (
    <textarea
      {...rest}
      aria-invalid={invalid || undefined}
      aria-describedby={`${rest.id}-message`}
      className={`${CONTROL} max-h-48 min-h-16 py-2 [field-sizing:content] ${invalid ? "border-danger" : "border-border-strong"} ${className ?? ""}`}
    />
  );
}
