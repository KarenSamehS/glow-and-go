/** Arabic keyboards type ٤٩٫٩٠ and some people type 49,90. Both mean 49.90. */
export function cleanNumber(typed: string): string {
  return typed
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[٫,]/g, '.')
    .trim();
}
