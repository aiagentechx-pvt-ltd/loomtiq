import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { RulesEvaluationError } from '../domain/errors';
import type { ChildMessage, ChildReply } from './protocol';

/**
 * Decision documents are evaluated and checked in a small pool of child processes, never in the
 * host process (technical plan D18). The engine runs native code: a JavaScript timeout cannot
 * stop it and the V8 heap limit does not cover its memory. So a child process is killed when
 * - a request runs past its deadline (the native work dies with the process);
 * - its main thread stops sending heartbeats (the watchdog);
 * - its resident memory goes over its memory limit;
 * - it crashes.
 * The pool starts a fresh child for the next request. Documents are cached in each child by
 * content hash, so a large table is sent to a child once.
 *
 * The memory limit is on the child's resident memory (RSS, which counts native allocations and
 * Node's own baseline of a few tens of MB). The pool checks it on every watchdog tick while a
 * request runs: on Linux it reads `/proc/<pid>/status`, which works even when the child's main
 * thread is stuck; elsewhere it uses the RSS the child reports in its heartbeat. The V8 heap limit
 * (half the memory limit) still applies inside the child.
 *
 * This is a polled limit, not a kernel one: a child can overshoot it for up to one tick
 * (`HEARTBEAT_CHECK_MS`) before it is killed. `ulimit -d` cannot be used on Linux, because V8's
 * start-up address-space reservations count against it and the child cannot start. A hard limit
 * belongs on the container (a cgroup memory limit) that runs the API.
 */

export interface RulesSandboxOptions {
  /** Child processes, each running one request at a time. Default 2. */
  poolSize?: number;
  /** Resident-memory limit per child in MB; V8 gets half as its heap limit. Default 512. */
  memoryMb?: number;
  /** Deadline of one evaluation. Default 2000 ms. */
  timeoutMs?: number;
  /** Total time for checking one document. Default 5000 ms. */
  checkBudgetMs?: number;
  /** A child that sends no heartbeat for this long during a request is stopped. Default 2000 ms. */
  silenceMs?: number;
  /** Children interactive checks may use at once. Default `poolSize - 1`, at least 1. */
  interactiveConcurrency?: number;
  /** Interactive checks that may wait. More are refused at once with reason `busy`. Default 8. */
  interactiveQueue?: number;
  /** A child is replaced after this many requests, which bounds slow leaks. Default 2000. */
  maxRequestsPerChild?: number;
  /**
   * The child script. Defaults to `child.js` (or `child.ts` when running from source) next to
   * this file. A host that bundles this package ships the built child and passes its path.
   */
  childPath?: string;
}

/** Interactive checks (while a user types) wait behind evaluations and save-time checks. */
export type RulesPriority = 'normal' | 'interactive';

export interface RulesSandboxStats {
  /** Child processes started. */
  started: number;
  /** Child processes that stopped: killed at a deadline or by the watchdog, out of memory, crashed, replaced, or shut down. */
  stopped: number;
  /** Documents sent to a child. A cached document is not sent again. */
  documentsSent: number;
  /** Requests answered by a child. */
  requests: number;
}

const HEARTBEAT_CHECK_MS = 50;
/** Document hashes a child is assumed to hold. The child keeps fewer when memory requires. */
const KNOWN_PER_CHILD = 64;

interface Pending {
  id: number;
  resolve: (reply: ChildReply) => void;
  reject: (error: RulesEvaluationError) => void;
}

function defaultChildPath(): string {
  // Running from source (tests), Node runs the TypeScript child directly.
  return join(__dirname, `child${extname(__filename) === '.ts' ? '.ts' : '.js'}`);
}

/** Resident memory in bytes from the text of `/proc/<pid>/status`, or `undefined` when absent. */
export function residentBytes(status: string): number | undefined {
  const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status);
  return match ? Number(match[1]) * 1024 : undefined;
}

/** How the pool reads a child's resident memory on this platform. */
export type MemoryWatch = 'process-table' | 'heartbeat';

const MEMORY_WATCH: MemoryWatch = process.platform === 'linux' ? 'process-table' : 'heartbeat';

function readResidentBytes(pid: number | undefined): number | undefined {
  if (MEMORY_WATCH !== 'process-table' || pid === undefined) return undefined;
  try {
    return residentBytes(readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    // The child has just exited.
    return undefined;
  }
}

function exitReason(code: number | null, signal: NodeJS.Signals | null, memoryMb: number): RulesEvaluationError {
  if (signal === 'SIGABRT' || code === 134) {
    return new RulesEvaluationError('memory', `The rules sandbox exceeded its ${memoryMb} MB memory limit and was stopped.`);
  }
  return new RulesEvaluationError('crashed', `The rules sandbox exited unexpectedly (${signal ?? `code ${code}`}).`);
}

class Child {
  readonly process: ChildProcess;
  readonly ready: Promise<void>;
  /** Document hashes sent to this child, oldest first. */
  readonly known = new Set<string>();
  requests = 0;
  dead = false;
  /** Resident memory the child last reported, in bytes. */
  reportedRss = 0;
  private lastMessage = Date.now();
  private pending?: Pending;
  private nextId = 1;

  constructor(
    childPath: string,
    readonly memoryMb: number,
    private readonly onStop: () => void,
  ) {
    const args = [`--max-old-space-size=${Math.max(64, Math.floor(memoryMb / 2))}`];
    if (extname(childPath) === '.ts') args.push('--disable-warning=MODULE_TYPELESS_PACKAGE_JSON');
    args.push(childPath);
    // Tenants write the documents, so a child gets none of the host's environment (database
    // URLs, keys). Windows needs SystemRoot to load native modules.
    const env: NodeJS.ProcessEnv =
      process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
    const options = { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] as const, serialization: 'advanced' as const, env };
    this.process = spawn(process.execPath, args, { ...options, stdio: [...options.stdio] });
    // An idle pool never keeps the host alive; a request in flight keeps its watchdog timer.
    this.process.unref();
    this.process.channel?.unref();

    let markReady!: () => void;
    let failStart!: (error: RulesEvaluationError) => void;
    this.ready = new Promise<void>((resolve, reject) => {
      markReady = resolve;
      failStart = reject;
    });
    this.ready.catch(() => undefined);
    const keepAlive = setInterval(() => undefined, 1000);
    void this.ready.finally(() => clearInterval(keepAlive)).catch(() => undefined);

    this.process.on('message', (message: ChildMessage) => {
      this.lastMessage = Date.now();
      if ('beat' in message) {
        if (typeof message.rss === 'number') this.reportedRss = message.rss;
      } else if ('ready' in message) {
        markReady();
      } else if ('id' in message && this.pending?.id === message.id) {
        const pending = this.pending;
        this.pending = undefined;
        pending.resolve(message);
      }
    });
    this.process.on('exit', (code, signal) => {
      const error = exitReason(code, signal, memoryMb);
      this.markDead();
      failStart(error);
      this.pending?.reject(error);
      this.pending = undefined;
    });
    this.process.on('error', (cause) => {
      const error = new RulesEvaluationError('unavailable', `The rules sandbox could not start: ${cause.message}`);
      this.markDead();
      failStart(error);
      this.pending?.reject(error);
      this.pending = undefined;
    });
  }

  private markDead(): void {
    if (!this.dead) {
      this.dead = true;
      this.onStop();
    }
  }

  kill(): void {
    this.markDead();
    try {
      this.process.kill('SIGKILL');
    } catch {
      // Already gone.
    }
  }

  /** Resident memory in bytes: from the process table where the platform has one, else as last reported. */
  residentBytes(): number {
    return readResidentBytes(this.process.pid) ?? this.reportedRss;
  }

  /**
   * One request. Rejects, and kills the child, at the deadline, after `silenceMs` without a
   * message, or when its resident memory goes over the limit.
   */
  request(message: Record<string, unknown>, deadlineMs: number, silenceMs: number): Promise<ChildReply> {
    const id = this.nextId++;
    const started = Date.now();
    this.lastMessage = started;
    return new Promise<ChildReply>((resolve, reject) => {
      const watchdog = setInterval(() => {
        const now = Date.now();
        let error: RulesEvaluationError | undefined;
        if (now - started > deadlineMs) {
          error = new RulesEvaluationError('timeout', `The rules sandbox took longer than ${deadlineMs} ms and was stopped.`);
        } else if (this.residentBytes() > this.memoryMb * 1024 * 1024) {
          error = new RulesEvaluationError('memory', `The rules sandbox exceeded its ${this.memoryMb} MB memory limit and was stopped.`);
        } else if (now - this.lastMessage > silenceMs) {
          error = new RulesEvaluationError('unresponsive', `The rules sandbox stopped responding for ${silenceMs} ms and was stopped.`);
        }
        if (error) {
          this.pending = undefined;
          clearInterval(watchdog);
          this.kill();
          reject(error);
        }
      }, HEARTBEAT_CHECK_MS);
      this.pending = {
        id,
        resolve: (reply) => {
          clearInterval(watchdog);
          resolve(reply);
        },
        reject: (error) => {
          clearInterval(watchdog);
          reject(error);
        },
      };
      this.process.send({ ...message, id }, (cause) => {
        if (cause && this.pending?.id === id) {
          this.pending.reject(new RulesEvaluationError('crashed', `The rules sandbox could not be reached: ${cause.message}`));
          this.pending = undefined;
          this.kill();
        }
      });
    });
  }
}

interface Task {
  op: 'evaluate' | 'check';
  key: string;
  content: unknown;
  bytes: number;
  args: Record<string, unknown>;
  deadlineMs: number;
}

/** A pool of sandbox child processes. Most hosts use the shared pool from `getRulesSandbox()`. */
export class RulesSandbox {
  readonly poolSize: number;
  readonly memoryMb: number;
  readonly timeoutMs: number;
  readonly checkBudgetMs: number;
  readonly silenceMs: number;
  readonly interactiveConcurrency: number;
  readonly interactiveQueue: number;
  /** How the resident-memory limit is read: the process table on Linux, the heartbeat elsewhere. */
  readonly memoryWatch: MemoryWatch = MEMORY_WATCH;
  private readonly maxRequestsPerChild: number;
  private readonly childPath: string;
  private readonly idle: Child[] = [];
  private live = 0;
  /** Evaluations and save-time checks waiting for a child. Always served first. */
  private readonly waiters: ((child: Child) => void)[] = [];
  /** Interactive checks waiting for a slot. */
  private readonly interactiveWaiters: (() => void)[] = [];
  private interactiveRunning = 0;
  private disposed = false;
  private readonly counters: RulesSandboxStats = { started: 0, stopped: 0, documentsSent: 0, requests: 0 };

  constructor(options: RulesSandboxOptions = {}) {
    this.poolSize = Math.max(1, Math.floor(options.poolSize ?? 2));
    this.memoryMb = Math.max(64, options.memoryMb ?? 512);
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.checkBudgetMs = options.checkBudgetMs ?? 5000;
    this.silenceMs = options.silenceMs ?? 2000;
    this.interactiveConcurrency = Math.max(1, options.interactiveConcurrency ?? this.poolSize - 1);
    this.interactiveQueue = Math.max(0, options.interactiveQueue ?? 8);
    this.maxRequestsPerChild = Math.max(1, options.maxRequestsPerChild ?? 2000);
    this.childPath = options.childPath ?? defaultChildPath();
  }

  /** Counters for diagnostics and tests. */
  stats(): RulesSandboxStats {
    return { ...this.counters };
  }

  /** Interactive checks running and waiting. */
  get interactiveLoad(): { running: number; queued: number } {
    return { running: this.interactiveRunning, queued: this.interactiveWaiters.length };
  }

  /** Process ids of the idle children. */
  get idlePids(): number[] {
    return this.idle.filter((child) => !child.dead && child.process.pid !== undefined).map((child) => child.process.pid as number);
  }

  /**
   * Evaluate one decision document on one input and return the engine's result. Throws
   * `RulesEvaluationError` when the evaluation times out, the child stops answering, runs out of
   * memory or crashes, or the engine reports an error.
   */
  async evaluate(
    content: unknown,
    input: Record<string, unknown>,
    options: { timeoutMs?: number } = {},
  ): Promise<unknown> {
    const { key, bytes } = this.hashOf(content);
    return this.task({
      op: 'evaluate',
      key,
      content,
      bytes,
      args: { input },
      deadlineMs: options.timeoutMs ?? this.timeoutMs,
    });
  }

  /**
   * Check a document statically: it compiles and every cell expression parses, within the total
   * check budget. Returns the problems found; an empty list means the document is fine. With
   * `priority: 'interactive'` the check waits behind evaluations and save-time checks, and a full
   * queue throws `RulesEvaluationError` with reason `busy`.
   */
  async check(content: unknown, options: { priority?: RulesPriority } = {}): Promise<string[]> {
    const { key, bytes } = this.hashOf(content);
    const interactive = options.priority === 'interactive';
    if (interactive) await this.interactiveSlot(true);
    try {
      const value = await this.task({
        op: 'check',
        key,
        content,
        bytes,
        args: { budgetMs: this.checkBudgetMs },
        // The child keeps to the budget itself and reports what it could not check; this is the hard stop.
        deadlineMs: this.checkBudgetMs + 1000,
      });
      return Array.isArray(value) ? value.map(String) : ['The check returned no result.'];
    } finally {
      if (interactive) {
        this.interactiveRunning -= 1;
        this.wakeInteractive();
      }
    }
  }

  /** Start a child (if none is idle) and report its memory limit and current resident memory. */
  async probe(): Promise<{ memoryLimitBytes: number; residentBytes: number; memoryWatch: MemoryWatch }> {
    const child = await this.acquire();
    try {
      return { memoryLimitBytes: this.memoryMb * 1024 * 1024, residentBytes: child.residentBytes(), memoryWatch: this.memoryWatch };
    } finally {
      this.release(child);
    }
  }

  /** Stop every child. Requests in flight finish or fail; later requests fail with `unavailable`. */
  dispose(): void {
    this.disposed = true;
    for (const child of this.idle.splice(0)) child.kill();
    for (const wake of this.interactiveWaiters.splice(0)) wake();
  }

  private hashOf(content: unknown): { key: string; bytes: number } {
    const json = JSON.stringify(content) ?? 'null';
    return { key: createHash('sha256').update(json).digest('hex'), bytes: json.length };
  }

  private async task(task: Task): Promise<unknown> {
    const child = await this.acquire();
    try {
      const send = (withContent: boolean) =>
        child.request(
          { op: task.op, key: task.key, ...(withContent ? { content: task.content, bytes: task.bytes } : {}), ...task.args },
          task.deadlineMs,
          this.silenceMs,
        );
      const withContent = !child.known.has(task.key);
      if (withContent) this.counters.documentsSent += 1;
      let reply = await send(withContent);
      if ('missing' in reply) {
        // The child dropped the document from its cache.
        this.counters.documentsSent += 1;
        reply = await send(true);
      }
      if ('missing' in reply) throw new RulesEvaluationError('crashed', 'The rules sandbox lost the document.');
      child.known.delete(task.key);
      child.known.add(task.key);
      if (child.known.size > KNOWN_PER_CHILD) {
        const oldest = child.known.values().next().value;
        if (oldest !== undefined) child.known.delete(oldest);
      }
      child.requests += 1;
      this.counters.requests += 1;
      if (!reply.ok) throw new RulesEvaluationError('engine', reply.error);
      return reply.value;
    } finally {
      this.release(child);
    }
  }

  private startChild(): Child {
    this.live += 1;
    this.counters.started += 1;
    return new Child(this.childPath, this.memoryMb, () => {
      this.counters.stopped += 1;
    });
  }

  private async acquire(): Promise<Child> {
    if (this.disposed) throw new RulesEvaluationError('unavailable', 'The rules sandbox is shut down.');
    while (this.idle.length > 0) {
      const child = this.idle.pop() as Child;
      if (!child.dead) return child;
      this.live -= 1;
    }
    if (this.live < this.poolSize) {
      if (!existsSync(this.childPath)) {
        throw new RulesEvaluationError('unavailable', `The rules sandbox child script is missing: ${this.childPath}.`);
      }
      const child = this.startChild();
      try {
        await child.ready;
      } catch (error) {
        this.live -= 1;
        child.kill();
        throw error;
      }
      return child;
    }
    const child = await new Promise<Child>((resolve) => this.waiters.push(resolve));
    return child.dead ? this.acquire() : child;
  }

  private release(child: Child): void {
    if (!child.dead && (child.requests >= this.maxRequestsPerChild || this.disposed)) child.kill();
    if (child.dead) {
      this.live -= 1;
      const waiter = this.waiters.shift();
      if (waiter && this.disposed) {
        // A dead child makes the waiter acquire again, which fails with `unavailable`.
        waiter(child);
      } else if (waiter) {
        // Hand the waiting request a fresh child. If it fails to start, the waiter acquires again.
        const fresh = this.startChild();
        fresh.ready.then(
          () => waiter(fresh),
          () => {
            this.live -= 1;
            waiter(fresh);
          },
        );
      } else {
        this.wakeInteractive();
      }
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter(child);
    } else {
      this.idle.push(child);
      this.wakeInteractive();
    }
  }

  /**
   * A slot for an interactive check: a child is free now, no evaluation or save-time check is
   * waiting, and fewer than `interactiveConcurrency` interactive checks run. Otherwise wait in a
   * bounded queue; a newcomer to a full queue is refused.
   */
  private async interactiveSlot(newcomer: boolean): Promise<void> {
    if (this.disposed) throw new RulesEvaluationError('unavailable', 'The rules sandbox is shut down.');
    const childFree = this.idle.some((child) => !child.dead) || this.live < this.poolSize;
    if (childFree && this.waiters.length === 0 && this.interactiveRunning < this.interactiveConcurrency) {
      this.interactiveRunning += 1;
      return;
    }
    if (newcomer && this.interactiveWaiters.length >= this.interactiveQueue) {
      throw new RulesEvaluationError('busy', 'The rules checker is busy. Try again.');
    }
    await new Promise<void>((resolve) => {
      if (newcomer) this.interactiveWaiters.push(resolve);
      else this.interactiveWaiters.unshift(resolve);
    });
    return this.interactiveSlot(false);
  }

  private wakeInteractive(): void {
    if (this.waiters.length > 0) return;
    this.interactiveWaiters.shift()?.();
  }
}
