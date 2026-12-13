"use client";
/**
 * "Permissions required" in the editor's "Then" section (design 04 section 15; AUT-2, ADR-119): a
 * switch for each thing the trigger and action need. An automation cannot be on while one is off
 * (the server refuses it), and a run that finds one off is skipped. Public: PermissionFields.
 */
import { Switch } from "@/components/ui/controls";
import { PERMISSION_LABELS } from "@/contracts/automation-permissions";
import { permissionsNeeded, type EditorForm } from "./editor-form";

type Props = {
  form: EditorForm;
  error: string | undefined;
  onChange: (change: Partial<EditorForm>) => void;
};

export function PermissionFields({ form, error, onChange }: Props) {
  const needed = permissionsNeeded(form);
  const { permissions } = form;
  const headingId = "automation-permissions-heading";
  const errorId = "automation-permissions-error";
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      {...(error === undefined ? {} : { "aria-describedby": errorId })}
      className="flex flex-col gap-2"
    >
      <h3 id={headingId} className="text-sm font-medium">
        Permissions required
      </h3>
      {needed.length === 0 ? (
        <p className="text-sm text-muted">
          This automation only uses what is already in Sage, so it needs no permissions.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted">
            It can only be on while these are on. To turn one off, pause the automation first.
          </p>
          <ul className="flex flex-col gap-1">
            {needed.map((permission) => (
              <li key={permission}>
                <Switch
                  label={PERMISSION_LABELS[permission]}
                  checked={permissions.includes(permission)}
                  onChange={(on) => {
                    const others = permissions.filter((item) => item !== permission);
                    onChange({ permissions: on ? [...others, permission] : others });
                  }}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {error === undefined ? null : (
        <p id={errorId} role="alert" className="text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
    </div>
  );
}
