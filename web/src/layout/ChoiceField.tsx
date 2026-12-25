import { type ComponentProps, useId } from 'react';
import { FieldError } from './Field.tsx';

/** One choice out of a few, with every option in view. */
export function ChoiceField({
  label,
  options,
  error,
  ...input
}: {
  label: string;
  options: {
    value: string;
    label: string;
    note?: string;
    disabled?: boolean;
  }[];
  error?: string;
} & ComponentProps<'input'>) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? id : undefined}>
      <legend className="mb-1.5 text-[15px] font-semibold">{label}</legend>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-13 items-center gap-2.5 rounded-xl border-[1.5px] border-edge bg-white px-3.5 py-2.5 text-[15px] font-semibold has-checked:border-burgundy has-checked:bg-blush has-checked:ring-1 has-checked:ring-burgundy has-disabled:border-line has-disabled:bg-transparent has-disabled:text-quiet"
          >
            <input
              {...input}
              type="radio"
              value={option.value}
              disabled={option.disabled}
              className="size-5.5 flex-none accent-burgundy"
            />
            <span>
              {option.label}
              {option.note && <span className="block">{option.note}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <div className="mt-1.5">
          <FieldError id={id}>{error}</FieldError>
        </div>
      )}
    </fieldset>
  );
}
