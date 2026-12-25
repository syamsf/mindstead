import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ServerError, type Server } from './server.ts';

interface Props {
  server: Server;
  onSignIn: () => void;
}

export function SignInPage(props: Props) {
  return (
    <main className="sign-in">
      <h1>Mindstead</h1>
      <SignInForm {...props} />
    </main>
  );
}

export function SignInForm({ server, onSignIn }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Seconds until the server takes another password. */
  const [wait, setWait] = useState(0);

  useEffect(() => field.current!.focus(), []);
  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBusy || wait > 0) return;
    setIsBusy(true);
    setProblem(null);
    try {
      await server.signIn(field.current!.value);
      onSignIn();
    } catch (error) {
      const { problem: kind, seconds } = error instanceof ServerError ? error : new ServerError('refused');
      if (kind === 'wait') setWait(seconds);
      else if (kind === 'wrong-password') setProblem('That is not the password.');
      else if (kind === 'offline') setProblem('The server cannot be reached. Check the connection and try again.');
      else setProblem('Signing in did not work. Look at the log of the server for the reason.');
      field.current?.select();
    } finally {
      setIsBusy(false);
    }
  }

  const message = wait > 0 ? `Too many wrong passwords. Try again in ${wait} ${wait === 1 ? 'second' : 'seconds'}.` : problem;
  return (
    <form className="sign-in-form" onSubmit={onSubmit}>
      <label className="field">
        Password
        <input ref={field} type="password" autoComplete="current-password" required />
      </label>
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
      <button type="submit" className="primary" disabled={isBusy || wait > 0}>
        Sign in
      </button>
    </form>
  );
}
