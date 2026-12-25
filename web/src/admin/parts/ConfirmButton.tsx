import { useState } from 'react';
import { lineButton, textButton } from '../../layout/styles.ts';

/** Asks once more before something that cannot be undone here. */
export function ConfirmButton({
  label,
  question,
  confirm,
  disabled = false,
  onConfirm,
}: {
  label: string;
  question: string;
  /** The button that really does it, such as "Yes, cancel it". */
  confirm: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [isAsking, setIsAsking] = useState(false);
  if (!isAsking) {
    return (
      <button
        type="button"
        className={textButton}
        disabled={disabled}
        onClick={() => setIsAsking(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <div role="group" aria-label={question} className="grid gap-2">
      <p className="font-semibold">{question}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          autoFocus
          className={lineButton}
          disabled={disabled}
          onClick={() => {
            setIsAsking(false);
            onConfirm();
          }}
        >
          {confirm}
        </button>
        <button
          type="button"
          className={textButton}
          onClick={() => setIsAsking(false)}
        >
          Go back
        </button>
      </div>
    </div>
  );
}
