/** One line of a sum, inside a <dl>. */
export function AmountRow({
  label,
  amount,
  isTotal = false,
}: {
  label: string;
  amount: string;
  isTotal?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-3.5 ${isTotal ? 'mt-1.5 border-t-2 border-burgundy pt-3 text-xl font-bold' : 'py-1.5'}`}
    >
      <dt>{label}</dt>
      <dd className="text-right font-semibold">{amount}</dd>
    </div>
  );
}
