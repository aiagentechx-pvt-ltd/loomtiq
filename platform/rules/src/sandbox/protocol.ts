/**
 * Messages between the sandbox pool and a child process. Types only: the child imports them with
 * `import type`, so it stays a single file Node can run on its own.
 */

/** Evaluate one decision document on one input. */
export interface EvaluateRequest {
  id: number;
  op: 'evaluate';
  /** Content hash of the document. The child caches the compiled document under it. */
  key: string;
  /** Sent only when the child does not have `key` cached. */
  content?: unknown;
  /** Size of the serialized document, for the child's cache limit. */
  bytes?: number;
  input: Record<string, unknown>;
}

/** Statically check one decision document: it compiles and every cell expression parses. */
export interface CheckRequest {
  id: number;
  op: 'check';
  key: string;
  content?: unknown;
  bytes?: number;
  /** Total time the check may take. Cells left unchecked when it runs out are an issue. */
  budgetMs: number;
}

export type ChildRequest = EvaluateRequest | CheckRequest;

export type ChildReply =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string }
  | { id: number; missing: true };

/** First message of a child: it is ready. */
export interface ChildReady {
  ready: true;
}

/**
 * Sent by the child's main thread at a fixed interval; silence means the thread is stuck. `rss` is
 * the child's resident memory in bytes, which the pool checks against its memory limit where it
 * cannot read the process table itself.
 */
export interface ChildBeat {
  beat: true;
  rss?: number;
}

export type ChildMessage = ChildReply | ChildReady | ChildBeat;
