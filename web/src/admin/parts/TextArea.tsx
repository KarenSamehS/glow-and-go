import { type ComponentProps, useId } from 'react';

/** A box for longer text, with its label. It grows with what is typed. */
export function TextArea({
  label,
  ...input
}: { label: string } & ComponentProps<'textarea'>) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        className="field-sizing-content min-h-40 w-full resize-y rounded-xl border-[1.5px] border-edge bg-white px-3.5 py-2.5"
        {...input}
      />
    </div>
  );
}
