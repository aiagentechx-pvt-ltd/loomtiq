import { storedFileHeaders } from '../src/stored-file-headers';

function headersFor(name: string, contentType: string, sizeInBytes = 5): Record<string, string> {
  return storedFileHeaders({ name, contentType, sizeInBytes });
}

describe('the headers a stored file is sent with', () => {
  it('#191 TC1 sends the stored type and length with nosniff, a sandbox and no caching', () => {
    expect(headersFor('dock.png', 'image/png', 12)).toEqual({
      'cache-control': 'private, no-store',
      'content-type': 'image/png',
      'content-length': '12',
      'content-disposition': `inline; filename="dock.png"; filename*=UTF-8''dock.png`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    });
  });

  it('#191 TC2 opens a PNG or JPEG in the page and downloads every other type', () => {
    expect(headersFor('a.png', 'image/png')['content-disposition']).toMatch(/^inline;/);
    expect(headersFor('a.jpg', 'image/jpeg')['content-disposition']).toMatch(/^inline;/);
    for (const type of ['application/pdf', 'text/plain', 'image/svg+xml', 'image/gif', 'image/webp']) {
      expect(headersFor('a', type)['content-disposition']).toMatch(/^attachment;/);
    }
  });

  it('#191 TC3 keeps a stored name from breaking out of the header', () => {
    const header = headersFor('a";\r\nSet-Cookie: x=1\..\/b.txt', 'text/plain')['content-disposition'];
    expect(header).not.toMatch(/[\r\n]/);
    const plain = /filename="([^"]*)"/.exec(header ?? '')?.[1] ?? '';
    expect(plain).not.toMatch(/["\/;\r\n:=]/);
    expect(header?.split('filename=').length).toBe(2);
  });

  it('#191 TC4 keeps a name that is not ASCII in the encoded form only', () => {
    const header = headersFor('रिपोर्ट.pdf', 'application/pdf')['content-disposition'];
    expect(header).toContain(`filename="_`);
    expect(header).toContain(`filename*=UTF-8''%E0%A4%B0`);
  });

  it('#191 TC5 falls back to a fixed name when nothing printable is left', () => {
    expect(headersFor('\u0000\u0001', 'text/plain')['content-disposition']).toContain('filename="file"');
  });
});
