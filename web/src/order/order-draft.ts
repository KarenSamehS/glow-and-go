import { emptyOrder, type OrderValues } from './order-form.ts';

const STORAGE_KEY = 'glow-and-go-order-draft';

/** An unsent order, and the key that stops it from being ordered twice. */
export interface OrderDraft {
  idempotencyKey: string;
  values: OrderValues;
}

export function newDraft(): OrderDraft {
  return { idempotencyKey: crypto.randomUUID(), values: emptyOrder() };
}

/**
 * Phones often reload a page after a visit to another app, and customers go
 * back and forth to SHEIN for each link. So the draft is kept until it is sent
 * or the tab is closed. It never leaves this browser.
 */
export function loadDraft(): OrderDraft {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as OrderDraft | null;
    if (saved?.idempotencyKey && saved.values.items.length > 0) {
      // A draft from before the site was updated can miss newer fields.
      return { ...saved, values: { ...emptyOrder(), ...saved.values } };
    }
  } catch {
    // Storage is blocked or the text is damaged: start with an empty form.
  }
  return newDraft();
}

export function saveDraft(draft: OrderDraft): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Storage is blocked or full. The form works without it.
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked, so there is nothing to clear.
  }
}
