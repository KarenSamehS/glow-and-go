import { type ComponentProps, useId } from 'react';

/** A text input with its label and, if there are any, a note and its mistake. */
export function Field({
  label,
  note,
  error,
  ...input
}: {
  label: string;
  note?: string;
  error?: string;
} & ComponentProps<'input'>) {
  const id = useId();
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error ? `${id}-error` : note ? `${id}-note` : undefined
        }
        className="min-h-12 w-full min-w-0 rounded-xl border-[1.5px] border-edge bg-white px-3.5 py-2.5 placeholder:text-quiet aria-invalid:border-2 aria-invalid:border-error"
        {...input}
      />
      {note && (
        <p id={`${id}-note`} className="text-sm text-quiet">
          {note}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({
  id,
  children,
}: {
  id?: string;
  children: string;
}) {
  return (
    <p id={id} className="text-[15px] font-semibold text-error">
      {children}
    </p>
  );
}
