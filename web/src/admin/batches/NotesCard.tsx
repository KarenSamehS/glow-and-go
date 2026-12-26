import { useForm } from 'react-hook-form';
import { card, cardTitle, lineButton } from '../../layout/styles.ts';
import { Problem } from '../parts/Problem.tsx';
import { SAVED } from '../parts/saved-form.ts';
import { TextArea } from '../parts/TextArea.tsx';
import { useChange } from '../queries.ts';
import { type Batch, changeBatch } from './batches-api.ts';

/** Anything Karen wants to remember about the batch. */
export function NotesCard({ batch }: { batch: Batch }) {
  const { register, handleSubmit, reset, formState } = useForm({
    values: { notes: batch.notes ?? '' },
    // Saving another part of the page must not undo what is typed here.
    resetOptions: { keepDirtyValues: true },
  });
  const { isDirty } = formState;
  const saving = useChange(async (typed: { notes: string }) => {
    await changeBatch(batch.id, { notes: typed.notes.trim() || null });
    reset(typed, SAVED);
  });
  return (
    <section aria-label="Notes" className={`${card} border-butter bg-butter`}>
      <h2 className={cardTitle}>Notes</h2>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving.isPending) {
            void handleSubmit((typed) => saving.mutate(typed))();
          }
        }}
      >
        <TextArea
          label="Only you see these"
          maxLength={1000}
          readOnly={saving.isPending}
          {...register('notes')}
        />
        <Problem error={saving.error} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="submit"
            className={lineButton}
            disabled={!isDirty || saving.isPending}
          >
            Save notes
          </button>
          {isDirty && !saving.isPending && (
            <span className="text-sm font-semibold">Not saved yet</span>
          )}
        </div>
      </form>
    </section>
  );
}
