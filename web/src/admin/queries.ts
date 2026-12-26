import {
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { ApiError } from '../api/client.ts';
import { notAccepted } from './not-accepted.ts';
import { callAdmin } from './session.ts';

/** Something the dashboard reads. It is asked for again on every visit. */
export function adminQuery<T>(path: string) {
  return queryOptions({
    queryKey: ['admin', path],
    queryFn: ({ signal }) => callAdmin<T>(path, { signal }),
    staleTime: 5_000,
  });
}

/**
 * Something the dashboard changes. One change can show in many places, so
 * everything on the screen is read again, also after a failure: a request that
 * got no answer may still have been saved. It stays "pending" until then, so a
 * button cannot be pressed for what is no longer true.
 */
export function useChange<Input = void, Answer = unknown>(
  send: (input: Input) => Promise<Answer>,
  onSaved?: (answer: Answer) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSettled: async (answer, error) => {
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      if (!error) onSaved?.(answer as Answer);
    },
  });
}

/** Says what went wrong, and what to do about it. */
export function problem(error: Error): string {
  if (error instanceof ApiError) {
    if (error.reason && [400, 404, 409].includes(error.status)) {
      return error.reason;
    }
    if (error.status === 400) return notAccepted(error.mistakes);
    if (error.status === 401) return 'Log in again.';
    if (error.status === 429) return 'Too many tries. Wait a few minutes.';
  }
  return 'There was no answer, so this may not be saved. Check your internet, then look at the page again before you repeat it.';
}
