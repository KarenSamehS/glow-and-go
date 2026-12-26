import { useQuery } from '@tanstack/react-query';
import { lineButton } from '../layout/styles.ts';

/**
 * Asks for a refresh once the site has a newer version than this page, because
 * the API may then refuse what this page sends. It looks when the owner comes
 * back to the page and, as part of the "admin" queries, after every change.
 */
export function NewVersion() {
  // Its name changes with every version. There is none during development.
  const script = document
    .querySelector('script[type="module"][src^="/assets/"]')
    ?.getAttribute('src');
  const { data: isOld } = useQuery({
    queryKey: ['admin', 'new-version', script],
    queryFn: async ({ signal }) => {
      const response = await fetch('/', { signal, cache: 'no-store' });
      return response.ok && !(await response.text()).includes(script!);
    },
    enabled: !!script,
  });
  if (!isOld) return null;
  return (
    <div
      role="status"
      className="sticky bottom-3 z-10 mx-auto mb-3 flex w-[calc(100%-1.5rem)] max-w-140 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border-[1.5px] border-burgundy bg-butter px-4 py-3"
    >
      <p className="min-w-0 flex-1 basis-60">
        <strong>The site was updated.</strong> Refresh before you save anything.
        What is typed here and not saved is lost.
      </p>
      <button
        type="button"
        className={lineButton}
        onClick={() => window.location.reload()}
      >
        Refresh
      </button>
    </div>
  );
}
