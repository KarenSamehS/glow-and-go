import type { UseFormReturn } from 'react-hook-form';
import { Field } from '../layout/Field.tsx';
import { card } from '../layout/styles.ts';
import { type OrderValues, rules } from './order-form.ts';

/** One link for everything. We open the cart and list its items ourselves. */
export function CartCard({ form }: { form: UseFormReturn<OrderValues> }) {
  const { register, formState } = form;
  return (
    <section aria-label="Your cart" className={`${card} border-line bg-paper`}>
      <h2 className="text-[21px] font-bold">Your cart</h2>
      <Field
        label="Cart link"
        type="url"
        placeholder="https://onelink.shein.com/..."
        autoComplete="off"
        error={formState.errors.cartUrl?.message}
        {...register('cartUrl', { validate: rules.cartUrl })}
      />
      <p className="text-[15px]">
        Share your cart from SHEIN UAE and paste the link here. Check the sizes,
        colors and quantities in your cart first, because we order what is in
        it.
      </p>
    </section>
  );
}
