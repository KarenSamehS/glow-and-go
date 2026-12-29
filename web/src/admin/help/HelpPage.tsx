import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { ApiError } from '../../api/client.ts';
import { Field } from '../../layout/Field.tsx';
import { card, cardTitle, mainButton, pageTitle } from '../../layout/styles.ts';
import { problem } from '../queries.ts';
import {
  askHelp,
  type HelpAnswer,
  type HelpSource,
  MAX_QUESTION_LENGTH,
} from './help-api.ts';

/** Asks how the app works. The answers come from docs/guide.md. */
export function HelpPage() {
  const { register, handleSubmit, formState } = useForm({
    defaultValues: { question: '' },
  });
  // Asking changes nothing, so nothing on the screen needs reading again.
  const asking = useMutation({ mutationFn: askHelp });

  return (
    <>
      <title>Help | Glow &amp; Go</title>
      <h1 className={pageTitle}>Help</h1>
      <p className="mt-2 max-w-[65ch] text-quiet">
        Ask how the app works, in English or Arabic. An AI model answers from
        the guide and names the sections it used, so you can check them.
      </p>
      <form
        className="mt-5 grid max-w-[720px] gap-3"
        noValidate
        onSubmit={(event) =>
          void handleSubmit(({ question }) => asking.mutate(question.trim()))(
            event,
          )
        }
      >
        <Field
          label="Your question"
          placeholder="When can an order be moved to Arrived?"
          autoComplete="off"
          dir="auto"
          error={formState.errors.question?.message}
          {...register('question', {
            validate: (value) =>
              !value.trim()
                ? 'Type a question.'
                : value.trim().length > MAX_QUESTION_LENGTH
                  ? `Keep it under ${MAX_QUESTION_LENGTH} characters.`
                  : true,
          })}
        />
        <button
          type="submit"
          className={`${mainButton} justify-self-start`}
          disabled={asking.isPending}
        >
          {asking.isPending ? 'Asking...' : 'Ask'}
        </button>
        <div role="alert" className="font-semibold text-error empty:hidden">
          {asking.error && trouble(asking.error)}
        </div>
      </form>
      {asking.data && <Answer answer={asking.data} />}
    </>
  );
}

function Answer({ answer: { answer, sources } }: { answer: HelpAnswer }) {
  const used = sources.filter(({ cited }) => cited);
  const unused = sources.filter(({ cited }) => !cited);
  return (
    <section
      aria-label="Answer"
      className={`${card} mt-6 max-w-[720px] border-line bg-white`}
    >
      <h2 className={cardTitle}>Answer</h2>
      <p dir="auto" className="whitespace-pre-line">
        {answer}
      </p>
      {used.length > 0 && <Sources title="From the guide" sources={used} />}
      {unused.length > 0 && (
        <Sources title="Also found, not used" sources={unused} />
      )}
    </section>
  );
}

function Sources({ title, sources }: { title: string; sources: HelpSource[] }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-[15px] font-bold">{title}</h3>
      <ul className="grid gap-2">
        {sources.map(({ number, heading, excerpt }) => (
          <li key={number} className="rounded-xl bg-blush px-3.5 py-2.5">
            <p className="font-semibold">
              [{number}] {heading}
            </p>
            <p className="text-sm text-quiet">{excerpt}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The API explains why the assistant is off or busy; show that as it is. */
function trouble(error: Error): string {
  if (error instanceof ApiError && error.status === 503 && error.reason) {
    return error.reason;
  }
  return problem(error);
}
