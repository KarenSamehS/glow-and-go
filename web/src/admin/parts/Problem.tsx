import { problem } from '../queries.ts';

/** What went wrong with a change, next to its button. */
export function Problem({ error }: { error: Error | null }) {
  return (
    <div role="alert" className="font-semibold text-error empty:hidden">
      {error && problem(error)}
    </div>
  );
}
