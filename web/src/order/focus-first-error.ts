import type { FieldErrors, FieldValues } from 'react-hook-form';

/**
 * Moves to the highest mistake on the page. React Hook Form would go by the
 * order in which fields first appeared, and these come and go.
 */
export function focusFirstError<T extends FieldValues>(errors: FieldErrors<T>) {
  const [first] = inputsOf(errors).sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
  first?.focus();
}

/** Errors are nested like the form's values, and each one has its input. */
function inputsOf(errors: object): HTMLElement[] {
  return Object.values(errors).flatMap((error: unknown) => {
    if (typeof error !== 'object' || error === null) return [];
    if ('ref' in error) {
      return error.ref instanceof HTMLElement ? [error.ref] : [];
    }
    return inputsOf(error);
  });
}
