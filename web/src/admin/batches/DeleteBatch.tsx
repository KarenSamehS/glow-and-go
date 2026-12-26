import { useNavigate } from 'react-router';
import { ConfirmButton } from '../parts/ConfirmButton.tsx';
import { Problem } from '../parts/Problem.tsx';
import { useChange } from '../queries.ts';
import { type Batch, deleteBatch } from './batches-api.ts';

/** Deletes the batch and its costs for good. Its customer orders stay. */
export function DeleteBatch({ batch }: { batch: Batch }) {
  const navigate = useNavigate();
  const deleting = useChange(async () => {
    await deleteBatch(batch.id);
    // Leave first, or this page would ask for a batch that is gone.
    await navigate('/admin/batches', { replace: true });
  });
  const erased =
    'Its rate, weight charges, notes and the AED you paid are erased, and you cannot get them back.';
  const kept =
    'Its customer orders are kept. The ones you have not bought yet move to your next open order, or wait for one. The ones already ordered from SHEIN stay as they are, but in no order, so their profit is no longer shown.';
  return (
    <div className="max-w-prose">
      <ConfirmButton
        label="Delete this order"
        question={`Delete ${batch.name} for good? ${erased}${batch.orderCount > 0 ? ` ${kept}` : ''}`}
        confirm="Yes, delete it"
        disabled={deleting.isPending}
        onConfirm={() => deleting.mutate()}
      />
      <Problem error={deleting.error} />
    </div>
  );
}
