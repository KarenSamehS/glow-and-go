import { useMutation } from '@tanstack/react-query';
import { ApiError } from '../api/client.ts';
import { Field } from '../layout/Field.tsx';
import { card, mainButton, pageTitle } from '../layout/styles.ts';
import { logIn } from './session.ts';

export function LoginPage() {
  const login = useMutation({ mutationFn: logIn });
  return (
    <main className="mx-auto max-w-[460px] px-4 pt-[12vh] pb-18">
      <title>Log in | Glow &amp; Go</title>
      <h1 className={pageTitle}>Your dashboard</h1>
      <form
        className={`${card} mt-6 border-line bg-paper`}
        onSubmit={(event) => {
          event.preventDefault();
          if (login.isPending) return;
          const typed = new FormData(event.currentTarget);
          login.mutate({
            email: String(typed.get('email')).trim(),
            password: String(typed.get('password')),
          });
        }}
      >
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          required
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <div role="alert" className="font-semibold text-error empty:hidden">
          {login.error && loginProblem(login.error)}
        </div>
        <button type="submit" className={mainButton} disabled={login.isPending}>
          {login.isPending ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </main>
  );
}

function loginProblem(error: Error): string {
  if (error instanceof ApiError && error.status === 401) {
    return 'The email or the password is wrong.';
  }
  if (error instanceof ApiError && error.status === 429) {
    return 'Too many tries. Wait 15 minutes, then log in again.';
  }
  return 'You could not be logged in. Check your internet, then try again.';
}
