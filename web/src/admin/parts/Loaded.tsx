import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError } from '../../api/client.ts';
import { lineButton } from '../../layout/styles.ts';

/** Shows what was read, or that it is loading or could not be read. */
export function Loaded<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.isFetching || !query.error) return <p role="status">Loading...</p>;
  if (query.error instanceof ApiError && query.error.status === 404) {
    return <p>{query.error.reason ?? 'This does not exist.'}</p>;
  }
  return (
    <div role="alert" className="grid justify-items-start gap-3">
      <p>This could not be loaded. Check your internet, then try again.</p>
      <button
        type="button"
        className={lineButton}
        onClick={() => void query.refetch()}
      >
        Try again
      </button>
    </div>
  );
}
