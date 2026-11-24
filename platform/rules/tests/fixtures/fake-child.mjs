// A stand-in sandbox child for the scheduling and recovery tests. It speaks the same protocol as
// src/sandbox/child.ts, with behaviour chosen by the request:
// - evaluate: input.block blocks the main thread, input.exit exits, input.grow allocates and
//   touches 16 MB every 20 ms without answering (heartbeats keep flowing), otherwise it answers
//   after input.delayMs with the input echoed back;
// - check: answers [] after content.delayMs.
const documents = new Map();
const held = [];
const send = (message) => process.send?.(message);

process.on('disconnect', () => process.exit(0));
setInterval(() => send({ beat: true, rss: process.memoryUsage.rss() }), 50);

process.on('message', (request) => {
  if (request.content !== undefined) documents.set(request.key, request.content);
  const content = documents.get(request.key);
  if (content === undefined) {
    send({ id: request.id, missing: true });
    return;
  }
  if (request.op === 'check') {
    setTimeout(() => send({ id: request.id, ok: true, value: [] }), content.delayMs ?? 0);
    return;
  }
  const input = request.input ?? {};
  if (input.exit) process.exit(3);
  if (input.grow) {
    // Filled, so the pages are resident and count towards RSS.
    setInterval(() => held.push(Buffer.alloc(16 * 1024 * 1024).fill(1)), 20);
    return;
  }
  if (input.block) {
    for (;;) {
      // A stuck main thread: no heartbeat, no reply.
    }
  }
  setTimeout(() => send({ id: request.id, ok: true, value: { echo: input } }), input.delayMs ?? 0);
});

send({ ready: true });
