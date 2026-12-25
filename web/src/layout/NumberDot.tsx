/** A burgundy circle with a number, for steps that happen in order. */
export function NumberDot({ children }: { children: number }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-[46px] flex-none place-items-center rounded-full bg-burgundy text-[19px] font-bold text-cream"
    >
      {children}
    </span>
  );
}
