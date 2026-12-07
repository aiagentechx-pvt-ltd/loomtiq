import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  downloadFile as downloadFileFromEntry,
  type DownloadFile as DownloadFileFromEntry,
} from '../form/entry';
import { downloadFile, type DownloadFile } from './download-file';

const STUB_OBJECT_URL = 'blob:kit-t04-download';

describe('download file', () => {
  const createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    void blob;
    return STUB_OBJECT_URL;
  });
  const revokeObjectURL = vi.fn((objectUrl: string) => {
    void objectUrl;
  });

  let previousCreateObjectURL: typeof URL.createObjectURL | undefined;
  let previousRevokeObjectURL: typeof URL.revokeObjectURL | undefined;
  let click: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    previousCreateObjectURL = URL.createObjectURL;
    previousRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  afterEach(() => {
    if (previousCreateObjectURL === undefined) {
      Reflect.deleteProperty(URL, 'createObjectURL');
    } else {
      URL.createObjectURL = previousCreateObjectURL;
    }
    if (previousRevokeObjectURL === undefined) {
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    } else {
      URL.revokeObjectURL = previousRevokeObjectURL;
    }
    click.mockRestore();
    vi.useRealTimers();
  });

  it('#251 KIT-T04 TC1 clicks a link with the file name and stubbed URL for text', async () => {
    const csv = 'po,qty\n55160,2\n';

    downloadFile({
      fileName: 'packing-list-PO-55160.csv',
      text: csv,
      contentType: 'text/csv',
    });

    expect(click).toHaveBeenCalledTimes(1);
    const clickedLink = click.mock.contexts[0];
    expect(clickedLink).toBeInstanceOf(HTMLAnchorElement);
    if (!(clickedLink instanceof HTMLAnchorElement)) {
      throw new Error('expected the click target to be an anchor');
    }
    expect(clickedLink.download).toBe('packing-list-PO-55160.csv');
    expect(clickedLink.getAttribute('href')).toBe(STUB_OBJECT_URL);
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    if (!(blob instanceof Blob)) {
      throw new Error('expected createObjectURL to receive a Blob');
    }
    expect(blob.type).toBe('text/csv');
    expect(await blob.text()).toBe(csv);
  });

  it('#251 KIT-T04 TC2 passes a blob input to createObjectURL unchanged', () => {
    const blob = new Blob(['pdf-bytes'], { type: 'application/pdf' });

    downloadFile({ fileName: 'packing-list-PO-55160.pdf', blob });

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(blob);
  });

  it('#251 KIT-T04 TC3 revokes the object URL once after 40 seconds', () => {
    vi.useFakeTimers();

    downloadFile({
      fileName: 'packing-list-PO-55160.csv',
      text: 'a',
      contentType: 'text/csv',
    });

    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(39_999);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith(STUB_OBJECT_URL);
  });

  it('#251 KIT-T04 TC4 leaves no anchor in document.body', () => {
    downloadFile({
      fileName: 'packing-list-PO-55160.csv',
      text: 'a',
      contentType: 'text/csv',
    });

    expect(document.body.querySelector('a')).toBeNull();
  });

  it('#251 KIT-T04 TC5 exports downloadFile and DownloadFile from the form entry', () => {
    expect(downloadFileFromEntry).toBe(downloadFile);
    expectTypeOf(downloadFile).toEqualTypeOf<DownloadFile>();
    expectTypeOf(downloadFileFromEntry).toEqualTypeOf<DownloadFileFromEntry>();
  });
});
