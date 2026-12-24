import { XmindError, type XmindErrorCode } from '@mindmap/core';
import { ServerError } from './server.ts';

export async function readFile(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export function download(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const PROBLEMS: Record<XmindErrorCode, string> = {
  legacy: 'was made with XMind 8 or earlier, which this app cannot open.',
  encrypted: 'is password-protected. Remove the password in XMind, then open it again.',
  'not-xmind': 'is not an .xmind file.',
  damaged: 'is damaged and could not be read. The file was not changed.',
  'too-large': 'is too large to open.',
  'unsafe-path': 'contains unsafe file paths, so it was not opened.',
};

/** Why the map called `name` cannot be opened. */
export function describeProblem(name: string, error: unknown): string {
  const problem = error instanceof XmindError ? PROBLEMS[error.code] : 'could not be opened. The file was not changed.';
  return `${name} ${problem}`;
}

const NAME_RULES = 'Names cannot start with a dot, end with a dot or a space, or contain / or \\.';

/** What went wrong with the map or folder called `name`, for people. */
export function explain(error: unknown, name: string): string {
  if (!(error instanceof ServerError)) return describeProblem(name, error);
  switch (error.problem) {
    case 'offline':
      return 'The server cannot be reached. Check the connection and try again.';
    case 'signed-out':
      return 'You are signed out.';
    case 'exists':
      return `The name “${name}” is taken here.`;
    case 'missing':
      return `${name} is no longer there.`;
    default:
      if (error.reason === 'bad-path') return `“${name}” cannot be used as a name. ${NAME_RULES}`;
      if (error.reason === 'too-long') return 'This name is too long.';
      if (error.reason === 'too-large') return `${name} is too large for the server.`;
      return `That did not work. The server reported: ${error.reason}.`;
  }
}
