import type { UseFormReturn } from 'react-hook-form';
import { ChoiceField } from '../layout/ChoiceField.tsx';
import { Field } from '../layout/Field.tsx';
import { card } from '../layout/styles.ts';
import { type OrderValues, rules } from './order-form.ts';

/** Who the order is for. Delivery or pickup is chosen after it arrives. */
export function DetailsCard({ form }: { form: UseFormReturn<OrderValues> }) {
  const {
    register,
    formState: { errors },
  } = form;

  return (
    <section
      aria-label="Your details"
      className={`${card} border-line bg-paper`}
    >
      <h2 className="text-[21px] font-bold">Your details</h2>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          label="Name"
          autoComplete="name"
          maxLength={100}
          error={errors.name?.message}
          {...register('name', { validate: rules.name })}
        />
        <Field
          label="Mobile number"
          type="tel"
          autoComplete="tel"
          placeholder="01012345678"
          error={errors.phone?.message}
          {...register('phone', { validate: rules.phone })}
        />
      </div>
      <ChoiceField
        label="City"
        options={[
          { value: 'alexandria', label: 'Alexandria' },
          { value: 'cairo', label: 'Cairo' },
        ]}
        error={errors.city?.message}
        {...register('city', { validate: rules.city })}
      />
    </section>
  );
}
