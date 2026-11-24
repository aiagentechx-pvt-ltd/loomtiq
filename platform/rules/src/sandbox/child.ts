/**
 * A sandbox child process (technical plan D18). It evaluates and checks decision documents one
 * request at a time. The pool kills it when a request runs past its deadline, when its main
 * thread stops sending heartbeats, or when it exceeds its memory limit.
 *
 * This file is run directly by Node, from source in tests and from the build output in a host,
 * so it imports only Node built-ins and the engine, plus types, and uses only TypeScript syntax
 * that Node can strip.
 */
import { slotBatch, ZenEngine, type ZenDecision } from '@gorules/zen-engine';
import type { CheckRequest, ChildMessage, ChildRequest, EvaluateRequest } from './protocol';

const HEARTBEAT_MS = 100;
/** Cached documents per child, by count and by serialized size. */
const CACHE_ENTRIES = 32;
const CACHE_BYTES = 64 * 1024 * 1024;
/** Cells parsed per engine call. The thread yields between batches, so heartbeats keep flowing. */
const CELL_BATCH = 200;
const MAX_ISSUES = 50;

interface Cached {
  content: object;
  bytes: number;
  decision?: ZenDecision;
}

const engine = new ZenEngine();
const cache = new Map<string, Cached>();
let cachedBytes = 0;

function send(message: ChildMessage): void {
  process.send?.(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function remember(key: string, content: unknown, bytes: number): void {
  if (!isRecord(content)) return;
  const previous = cache.get(key);
  if (previous) {
    cache.delete(key);
    cachedBytes -= previous.bytes;
  }
  cache.set(key, { content, bytes });
  cachedBytes += bytes;
  while (cache.size > 1 && (cache.size > CACHE_ENTRIES || cachedBytes > CACHE_BYTES)) {
    const [oldestKey, oldest] = cache.entries().next().value as [string, Cached];
    cache.delete(oldestKey);
    cachedBytes -= oldest.bytes;
  }
}

/** The cached document for a request, after storing the content it carried. */
function lookup(request: EvaluateRequest | CheckRequest): Cached | undefined {
  if (request.content !== undefined) remember(request.key, request.content, request.bytes ?? 0);
  return cache.get(request.key);
}

async function evaluate(request: EvaluateRequest, entry: Cached): Promise<unknown> {
  entry.decision ??= engine.createDecision(entry.content);
  const response = await entry.decision.evaluate(request.input);
  return response.result;
}

interface Cell {
  where: string;
  text: string;
  /** A condition cell of an input column with a field: `$` is that field. */
  unary: boolean;
}

function label(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

/** Every non-blank expression of the decision-table and expression nodes. A blank condition means "any". */
function cellsOf(content: object): Cell[] {
  const cells: Cell[] = [];
  const nodes = isRecord(content) && Array.isArray(content.nodes) ? content.nodes : [];
  for (const node of nodes) {
    if (!isRecord(node) || !isRecord(node.content)) continue;
    const nodeName = label(node.name, label(node.id, 'unnamed'));
    if (node.type === 'decisionTableNode') {
      const inputs = Array.isArray(node.content.inputs) ? node.content.inputs.filter(isRecord) : [];
      const outputs = Array.isArray(node.content.outputs) ? node.content.outputs.filter(isRecord) : [];
      const rules = Array.isArray(node.content.rules) ? node.content.rules : [];
      rules.forEach((rule, index) => {
        if (!isRecord(rule)) return;
        const columns = [
          ...inputs.map((column) => ({ column, unary: typeof column.field === 'string' && column.field !== '' })),
          ...outputs.map((column) => ({ column, unary: false })),
        ];
        for (const { column, unary } of columns) {
          if (typeof column.id !== 'string') continue;
          const text = rule[column.id];
          if (typeof text !== 'string' || text.trim() === '') continue;
          const where = `node "${nodeName}", rule ${index + 1}, column "${label(column.name, column.id)}"`;
          cells.push({ where, text, unary });
        }
      });
    } else if (node.type === 'expressionNode') {
      const expressions = Array.isArray(node.content.expressions) ? node.content.expressions : [];
      for (const expression of expressions) {
        if (!isRecord(expression) || typeof expression.value !== 'string' || expression.value.trim() === '') continue;
        const where = `node "${nodeName}", expression "${label(expression.key, 'unnamed')}"`;
        cells.push({ where, text: expression.value, unary: false });
      }
    }
  }
  return cells;
}

function yieldThread(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * The document compiles and every cell expression parses. Parsing is static: no cell is run.
 * Distinct cells are parsed once, in batches, within the request's time budget.
 */
async function check(request: CheckRequest, entry: Cached): Promise<string[]> {
  const deadline = Date.now() + request.budgetMs;
  try {
    engine.createDecision(entry.content).validate();
  } catch (error) {
    return [`The document does not compile: ${errorText(error)}`];
  }
  const cells = cellsOf(entry.content);
  const distinct = new Map<string, { text: string; unary: boolean; complete?: boolean }>();
  for (const cell of cells) distinct.set(`${cell.unary ? 'u' : 's'}:${cell.text}`, { text: cell.text, unary: cell.unary });
  const pending = [...distinct.entries()];
  for (let start = 0; start < pending.length; start += CELL_BATCH) {
    if (Date.now() > deadline) {
      return [`The check ran out of its ${request.budgetMs} ms budget after ${start} of ${pending.length} distinct cells.`];
    }
    const batch = pending.slice(start, start + CELL_BATCH);
    const results = slotBatch(
      batch.map(([id, cell]) => ({
        id,
        text: cell.text,
        pos: cell.text.length,
        unary: cell.unary,
        role: cell.unary ? 'unary' : 'value',
        scope: { type: 'any' },
      })),
    );
    for (const { id, result } of results) {
      const cell = distinct.get(id);
      if (cell) cell.complete = result.complete === true;
    }
    await yieldThread();
  }
  const issues: string[] = [];
  for (const cell of cells) {
    if (issues.length >= MAX_ISSUES) break;
    if (distinct.get(`${cell.unary ? 'u' : 's'}:${cell.text}`)?.complete !== true) {
      const shown = cell.text.length > 80 ? `${cell.text.slice(0, 80)}...` : cell.text;
      issues.push(`${cell.where}: "${shown}" does not parse.`);
    }
  }
  return issues;
}

async function handle(request: ChildRequest): Promise<void> {
  const entry = lookup(request);
  if (!entry) {
    send({ id: request.id, missing: true });
    return;
  }
  try {
    const value = request.op === 'evaluate' ? await evaluate(request, entry) : await check(request, entry);
    send({ id: request.id, ok: true, value });
  } catch (error) {
    send({ id: request.id, ok: false, error: errorText(error) });
  }
}

process.on('message', (message: ChildRequest) => {
  void handle(message);
});
process.on('disconnect', () => process.exit(0));
setInterval(() => send({ beat: true, rss: process.memoryUsage.rss() }), HEARTBEAT_MS);
send({ ready: true });
