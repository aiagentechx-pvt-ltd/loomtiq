import { photoDisposition } from '../domain/photo-headers';

describe('the header a goods receipt photo is sent with', () => {
  it('#69 TC2 opens an image in the page and downloads any other type', () => {
    expect(photoDisposition('a.png', 'image/png')).toMatch(/^inline;/);
    expect(photoDisposition('a.pdf', 'application/pdf')).toMatch(/^attachment;/);
    expect(photoDisposition('a.svg', 'image/svg+xml')).toMatch(/^attachment;/);
  });

  it('#69 TC2 keeps a stored name from breaking out of the header', () => {
    const header = photoDisposition('a"; x=1\\/b.png', 'image/png');
    expect(header).toContain('filename="a__ x_1__b.png"');
  });
});
