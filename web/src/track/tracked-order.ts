import { queryOptions } from '@tanstack/react-query';
import { ApiError } from '../api/client.ts';
import { type OrderLogin, trackOrder } from '../api/orders.ts';

/** One order, asked for again whenever the customer comes back to the page. */
export function trackedOrder(login: OrderLogin) {
  return queryOptions({
    queryKey: ['order', login.orderNumber, login.phone],
    queryFn: ({ signal }) => trackOrder(login, signal),
    // Long enough to not ask twice when the form has just asked.
    staleTime: 5_000,
  });
}

export function trackingProblem(error: Error): string {
  if (error instanceof ApiError && error.status === 404) {
    return 'No order was found with this order number and mobile number.';
  }
  if (error instanceof ApiError && error.status === 429) {
    return 'Too many tries came from your connection. Wait a minute, then try again.';
  }
  return 'We could not open your order. Check your internet, then try again.';
}
