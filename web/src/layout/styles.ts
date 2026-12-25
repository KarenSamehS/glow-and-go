// Looks shared by links and buttons, which are different elements.
const button =
  'inline-flex min-h-12 items-center justify-center rounded-full border-2 px-6 py-2 text-center text-[17px] font-bold disabled:cursor-not-allowed disabled:border-line disabled:bg-line disabled:text-quiet';

export const mainButton = `${button} border-burgundy bg-burgundy text-cream hover:bg-burgundy-dark`;
// Its text is larger, because white on pink is harder to read.
export const pinkButton =
  'inline-flex min-h-12 items-center justify-center rounded-full border-2 border-hotpink bg-hotpink px-6 py-2 text-center text-[19px] font-bold text-white hover:border-hotpink-dark hover:bg-hotpink-dark disabled:cursor-not-allowed disabled:border-line disabled:bg-line disabled:text-quiet';
export const lineButton = `${button} border-burgundy hover:bg-blush`;
export const textButton =
  'min-h-11 text-[15px] font-semibold underline underline-offset-[3px]';
export const pageTitle =
  'font-display text-[clamp(2rem,5vw,2.875rem)] leading-[1.08]';
export const cardTitle = 'text-[21px] font-bold';
export const card =
  'grid content-start gap-4 rounded-[20px] border-[1.5px] p-4 sm:p-5';
export const page = 'mx-auto max-w-[1160px] px-[max(1rem,3vw)] pt-4 pb-18';
