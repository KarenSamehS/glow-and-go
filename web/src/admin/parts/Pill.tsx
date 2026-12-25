import type { ReactNode } from 'react';

const LOOK = {
  waiting: 'bg-mustard',
  light: 'bg-butter',
  pink: 'bg-softpink',
  blush: 'bg-blush',
  done: 'bg-burgundy text-cream',
  over: 'ring-[1.5px] ring-edge ring-inset',
};
export type PillLook = keyof typeof LOOK;

export function Pill({
  look,
  children,
}: {
  look: PillLook;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-block rounded-full px-3 py-0.5 text-sm font-semibold whitespace-nowrap ${LOOK[look]}`}
    >
      {children}
    </span>
  );
}
