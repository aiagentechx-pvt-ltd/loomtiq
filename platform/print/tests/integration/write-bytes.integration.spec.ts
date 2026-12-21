import { once } from 'node:events';
import { createServer, type Server } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeBytes } from '../../src/write-bytes';

const LOCAL_HOST = '127.0.0.1';

/** Calls `writeBytes` directly, because the guard always refuses the loopback address used here. */
describe('#913 writeBytes against a local server', () => {
  let printer: Server;
  let port: number;
  let connectionCount: number;
  let received: Buffer[];

  beforeEach(async () => {
    connectionCount = 0;
    received = [];
    printer = createServer((connection) => {
      connectionCount += 1;
      connection.write('a status reply nobody asked for');
      connection.on('data', (chunk) => received.push(chunk));
    });
    printer.listen(0, LOCAL_HOST);
    await once(printer, 'listening');
    const address = printer.address();
    if (address === null || typeof address === 'string') {
      throw new Error(`the test server has no port: ${address}`);
    }
    port = address.port;
  });

  afterEach(async () => {
    if (!printer.listening) return;
    printer.close();
    await once(printer, 'close');
  });

  it('#913 TC1 opens one connection, writes every byte, closes it and reports sent', async () => {
    const bytes = Buffer.alloc(64 * 1024, '^XA^FDcarton 7^FS^XZ');

    await expect(writeBytes({ host: LOCAL_HOST, port }, bytes)).resolves.toBe('sent');

    // The server closes only after its connections have, so this fails if one was left open.
    printer.close();
    await once(printer, 'close');
    expect(connectionCount).toBe(1);
    expect(Buffer.concat(received).equals(bytes)).toBe(true);
  });

  it('#913 TC7 reports failed when nothing listens on the port', async () => {
    printer.close();
    await once(printer, 'close');
    await expect(writeBytes({ host: LOCAL_HOST, port }, Buffer.from('^XA^XZ'))).resolves.toBe(
      'failed',
    );
  });
});
