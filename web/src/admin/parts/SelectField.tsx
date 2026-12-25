import { type ComponentProps, useId } from 'react';

/** A list to choose from, with its label. */
export function SelectField({
  label,
  options,
  ...select
}: {
  label: string;
  options: { value: string; label: string }[];
} & ComponentProps<'select'>) {
  const id = useId();
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
      </label>
      <select
        id={id}
        className="min-h-12 w-full min-w-0 rounded-xl border-[1.5px] border-edge bg-white px-3 py-2.5"
        {...select}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
