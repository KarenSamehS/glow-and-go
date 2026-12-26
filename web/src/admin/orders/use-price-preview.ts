import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toTyped } from '../../common/read-number.ts';
import type { ConfirmPrice, PricePreview } from './orders-api.ts';
import { type PriceDraft, toPrices } from './price-draft.ts';

/**
 * Asks the API what the typed prices come to, each time they change. The API
 * works out every suggestion and total, with the same code that confirms them,
 * so the forms do no sums of their own.
 */
export function usePricePreview({
  name,
  order,
  draft,
  ask,
}: {
  /** Which order the prices are for. */
  name: string | number;
  order: Parameters<typeof toPrices>[0];
  draft: PriceDraft;
  ask: (prices: ConfirmPrice) => Promise<PricePreview>;
}) {
  /** By item id. Empty without SHEIN's price. */
  const [suggestions, setSuggestions] = useState(
    () =>
      new Map(
        order.items.map(({ id, suggestedUnitPriceEgp }) => [
          id,
          toTyped(suggestedUnitPriceEgp ?? ''),
        ]),
      ),
  );
  const typed = toPrices(order, draft, suggestions);
  const prices = typed?.prices ?? null;
  // The quantity cannot change on a saved order, but it can on a new one.
  const quantities = order.items.map(({ quantity }) => quantity);
  const preview = useQuery({
    queryKey: ['admin', 'price-preview', name, prices, quantities],
    queryFn: () => ask(prices!),
    enabled: prices !== null && prices.items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });
  // The total on the screen must be for what is typed now.
  const isCurrent =
    prices !== null && preview.data !== undefined && !preview.isPlaceholderData;
  const isComplete = typed?.isComplete === true;

  // Another discount limit or SHEIN price brings other suggestions. A price
  // that was not typed follows them.
  if (isCurrent) {
    const isNew = preview.data.items.some(
      ({ id, suggestedUnitPriceEgp }) =>
        suggestions.get(id) !== toTyped(suggestedUnitPriceEgp ?? ''),
    );
    if (isNew) {
      setSuggestions(
        new Map(
          preview.data.items.map(({ id, suggestedUnitPriceEgp }) => [
            id,
            toTyped(suggestedUnitPriceEgp ?? ''),
          ]),
        ),
      );
    }
  }
  return {
    prices,
    suggestions,
    isCurrent,
    /** Nothing is missing or wrong in what is typed. */
    isComplete,
    /** Null unless it is for exactly what is typed now. */
    totals:
      isCurrent && isComplete && preview.data.itemsTotalEgp !== null
        ? {
            itemsTotalEgp: preview.data.itemsTotalEgp,
            depositEgp: preview.data.depositEgp!,
          }
        : null,
    aedToEgp: preview.data?.aedToEgp,
    error: preview.error,
  };
}
