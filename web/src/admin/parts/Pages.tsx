import { textButton } from '../../layout/styles.ts';

/** Goes through a long list, when it has more than one page. */
export function Pages({
  list: { page, pageSize, total },
  onPage,
}: {
  list: { page: number; pageSize: number; total: number };
  onPage: (page: number) => void;
}) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1 && page === 1) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-5">
      {page > 1 && (
        <button
          type="button"
          className={textButton}
          onClick={() => onPage(page - 1)}
        >
          Newer
        </button>
      )}
      <span>
        Page {page} of {Math.max(pages, page)}
      </span>
      {page < pages && (
        <button
          type="button"
          className={textButton}
          onClick={() => onPage(page + 1)}
        >
          Older
        </button>
      )}
    </nav>
  );
}
