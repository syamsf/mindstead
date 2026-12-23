import { XmindError, type XmindErrorCode } from '@mindmap/core';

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

export function withoutExtension(name: string): string {
  return name.replace(/\.xmind$/i, '');
}

const PROBLEMS: Record<XmindErrorCode, string> = {
  legacy: 'was made with XMind 8 or earlier, which this app cannot open.',
  encrypted: 'is password-protected. Remove the password in XMind, then open it again.',
  'not-xmind': 'is not an .xmind file.',
  damaged: 'is damaged and could not be read. The file was not changed.',
  'too-large': 'is too large to open.',
  'unsafe-path': 'contains unsafe file paths, so it was not opened.',
};

export function describeProblem(name: string, error: unknown): string {
  const problem = error instanceof XmindError ? PROBLEMS[error.code] : 'could not be opened. The file was not changed.';
  return `${name} ${problem}`;
}
