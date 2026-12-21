import { EventEmitter } from 'node:events';
import { connect } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGuardedSender, parseNetworks } from '../src';

vi.mock('node:net', () => ({ connect: vi.fn() }));

const HOST = '192.168.10.5';
const ZPL = '^XA^FDcarton 7^FS^XZ';
const MAX_JOB_BYTES = 65_536;

class FakeSocket extends EventEmitter {
  writableFinished = false;
  readonly end = vi.fn();
  readonly resume = vi.fn();
  readonly destroy = vi.fn();

  closeCleanly(): void {
    this.writableFinished = true;
    this.emit('close', false);
  }
}

describe('#913 guarded sender', () => {
  let socket: FakeSocket;
  const sender = createGuardedSender({ allowedNetworks: parseNetworks('192.168.10.0/24') });

  beforeEach(() => {
    vi.useFakeTimers();
    socket = new FakeSocket();
    vi.mocked(connect).mockReset();
    vi.mocked<(...args: never[]) => unknown>(connect).mockReturnValue(socket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('#913 TC1 writes the job once to port 9100 and reports it sent when the connection closes', async () => {
    const sending = sender.send({ host: HOST, zpl: ZPL });
    expect(socket.end).not.toHaveBeenCalled();
    socket.emit('connect');
    socket.closeCleanly();

    await expect(sending).resolves.toBe('sent');
    expect(connect).toHaveBeenCalledExactlyOnceWith({ host: HOST, port: 9100 });
    expect(socket.end).toHaveBeenCalledExactlyOnceWith(Buffer.from(ZPL));
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['a host name', { host: 'printer.example.com' }, 'printer_address_not_allowed'],
    ['an address outside the list', { host: '192.168.11.5' }, 'printer_address_not_allowed'],
    ['another port', { host: HOST, port: 22 }, 'printer_address_not_allowed'],
  ])('#913 TC5 opens no connection for %s', async (_case, address, code) => {
    await expect(sender.send({ ...address, zpl: ZPL })).rejects.toMatchObject({ code });
    expect(connect).not.toHaveBeenCalled();
  });

  it('#913 TC4 opens no connection when no network is allowed', async () => {
    const unconfigured = createGuardedSender({ allowedNetworks: [] });
    await expect(unconfigured.send({ host: HOST, zpl: ZPL })).rejects.toMatchObject({
      code: 'printing_not_configured',
    });
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([
    ['one byte too many', 'x'.repeat(MAX_JOB_BYTES + 1)],
    ['few characters but too many bytes', 'é'.repeat(MAX_JOB_BYTES / 2 + 1)],
  ])('#913 TC6 refuses a job of %s before connecting', async (_case, zpl) => {
    await expect(sender.send({ host: HOST, zpl })).rejects.toMatchObject({
      code: 'print_job_too_large',
    });
    expect(connect).not.toHaveBeenCalled();
  });

  it('#913 TC6 sends a job of exactly 64 KB', async () => {
    const sending = sender.send({ host: HOST, zpl: 'x'.repeat(MAX_JOB_BYTES) });
    socket.emit('connect');
    socket.closeCleanly();
    await expect(sending).resolves.toBe('sent');
  });

  it('#913 TC7 reports failed, with nothing written, after 3 s without a connection', async () => {
    const onSettled = vi.fn();
    const sending = sender.send({ host: HOST, zpl: ZPL }).finally(onSettled);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    await expect(sending).resolves.toBe('failed');
    expect(socket.end).not.toHaveBeenCalled();
    expect(socket.destroy).toHaveBeenCalled();
  });

  it('#913 TC7 reports failed when the connection is refused', async () => {
    const sending = sender.send({ host: HOST, zpl: ZPL });
    socket.emit('error', new Error('connect ECONNREFUSED'));
    socket.emit('close', true);
    await expect(sending).resolves.toBe('failed');
    expect(socket.end).not.toHaveBeenCalled();
  });

  it('#913 TC8 reports unknown for an error right after the write began', async () => {
    const sending = sender.send({ host: HOST, zpl: ZPL });
    socket.emit('connect');
    socket.emit('error', new Error('write ECONNRESET'));
    socket.emit('close', true);
    await expect(sending).resolves.toBe('unknown');
  });

  it('#913 TC8 reports unknown when the connection closes before every byte is flushed', async () => {
    const sending = sender.send({ host: HOST, zpl: ZPL });
    socket.emit('connect');
    socket.emit('close', false);
    await expect(sending).resolves.toBe('unknown');
  });

  it('#913 TC8 reports unknown 10 s after the write began, even if the printer keeps replying', async () => {
    const onSettled = vi.fn();
    const sending = sender.send({ host: HOST, zpl: ZPL }).finally(onSettled);
    await vi.advanceTimersByTimeAsync(2_000);
    socket.emit('connect');
    socket.writableFinished = true;
    await vi.advanceTimersByTimeAsync(9_999);
    socket.emit('data', Buffer.from('busy'));
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    await expect(sending).resolves.toBe('unknown');
    expect(socket.destroy).toHaveBeenCalled();
  });

  it('#913 TC9 neither returns nor logs what the printer replies', async () => {
    const logs = (['debug', 'error', 'info', 'log', 'warn'] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const outputs = [vi.spyOn(process.stdout, 'write'), vi.spyOn(process.stderr, 'write')];
    const sending = sender.send({ host: HOST, zpl: ZPL });
    socket.emit('connect');
    expect(socket.resume).toHaveBeenCalled();
    expect(socket.listenerCount('data') + socket.listenerCount('readable')).toBe(0);
    socket.emit('data', Buffer.from('printer secret'));
    socket.closeCleanly();

    await expect(sending).resolves.toBe('sent');
    for (const output of [...logs, ...outputs]) expect(output).not.toHaveBeenCalled();
  });
});
