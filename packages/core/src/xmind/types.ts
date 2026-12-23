/**
 * The raw JSON shapes inside a .xmind file. Every type is open-ended: files carry
 * fields this app does not know, and those must survive a save unchanged.
 */
export interface Extension {
  provider: string;
  content?: unknown;
  [key: string]: unknown;
}

export interface StyleRef {
  id?: string;
  properties?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface TopicChildren {
  attached?: Topic[];
  detached?: Topic[];
  summary?: Topic[];
  callout?: Topic[];
  [key: string]: Topic[] | undefined;
}

export interface Topic {
  id?: string;
  title?: string;
  structureClass?: string;
  branch?: string;
  width?: number;
  position?: { x: number; y: number };
  style?: StyleRef;
  extensions?: Extension[];
  children?: TopicChildren | null;
  [key: string]: unknown;
}

export interface Sheet {
  id?: string;
  title?: string;
  rootTopic: Topic;
  theme?: Record<string, unknown>;
  style?: StyleRef;
  relationships?: unknown[];
  extensions?: Extension[];
  [key: string]: unknown;
}

export interface Workbook {
  sheets: Sheet[];
  /** Every file in the zip except content.json and folder entries, by path. */
  entries: Record<string, Uint8Array>;
}
