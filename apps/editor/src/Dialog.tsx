import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

interface Props {
  title: string;
  /** Without it, the dialog stays until one of its buttons is used. */
  onCancel?: () => void;
  /** For dialogs that open by themselves: no button gets the focus, so that whoever is typing presses none. */
  isSudden?: boolean;
  className?: string;
  /** Puts the title among other things. */
  heading?: (title: ReactNode) => ReactNode;
  children: ReactNode;
}

/** While it is open, nothing behind it can be used. */
export function Dialog({ title, onCancel, isSudden, className, heading = title => title, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Before the effects of what is inside, which can only take the focus once the dialog is open.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (isSudden) element.focus();
    return () => element.close();
  }, []);
  // Browsers let a second Escape through regardless. If there still is something to see then, it comes back.
  useLayoutEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  });

  return (
    <dialog
      ref={dialog}
      className={className}
      aria-labelledby={titleId}
      tabIndex={isSudden ? -1 : undefined}
      onCancel={event => {
        event.preventDefault();
        onCancel?.();
      }}
      onClose={event => !event.currentTarget.open && onCancel?.()}
      onKeyDown={event => event.key === 'Escape' && !onCancel && event.preventDefault()}
    >
      {heading(<h2 id={titleId}>{title}</h2>)}
      {children}
    </dialog>
  );
}

/** Runs one action at a time and keeps its error message. */
export function useAction(describe: (error: unknown) => string) {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(action: () => Promise<void>) {
    if (isBusy) return;
    setIsBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(describe(error));
    } finally {
      setIsBusy(false);
    }
  }
  return { isBusy, problem, run };
}

interface FormDialogProps {
  title: string;
  confirm: string;
  /** Closes the dialog, or throws, in which case it stays open and shows the message from `describe`. */
  onConfirm: (data: FormData) => Promise<void>;
  describe: (error: unknown, data: FormData) => string;
  onCancel: () => void;
  children: ReactNode;
}

export function FormDialog({ title, confirm, onConfirm, describe, onCancel, children }: FormDialogProps) {
  const sent = useRef(new FormData());
  const { isBusy, problem, run } = useAction(error => describe(error, sent.current));
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sent.current = new FormData(event.currentTarget);
    void run(() => onConfirm(sent.current));
  }
  return (
    <Dialog title={title} onCancel={onCancel}>
      <form onSubmit={onSubmit}>
        {children}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            {confirm}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** A field for a name, with the whole name selected. */
export function NameField({ initial = '' }: { initial?: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.focus();
    input.current!.select();
  }, []);
  return (
    <label className="field">
      Name
      <input ref={input} name="name" defaultValue={initial} required autoComplete="off" />
    </label>
  );
}
