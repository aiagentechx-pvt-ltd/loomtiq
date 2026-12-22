import { describe, expect, it, vi } from 'vitest';
import { readReprintReasons } from './reprint-reasons-api';

function answer(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe('#924 reprint reasons read', () => {
  it('#924 TC6 reads the reasons with the words the server resolved', async () => {
    const fetchImpl = answer({
      ['data']: [
        {
          code: 'label_missing',
          messageKey: 'pack.apparel.label.reprintReason.label_missing',
          label: 'Label is missing',
        },
      ],
    });
    await expect(readReprintReasons(fetchImpl)).resolves.toEqual([
      { code: 'label_missing', label: 'Label is missing' },
    ]);
    expect(fetchImpl).toHaveBeenCalledWith('/v1/labelling/reprint-reasons', {
      credentials: 'same-origin',
    });
  });

  it('#924 TC6 fails when the read is refused', async () => {
    await expect(readReprintReasons(answer({}, 403))).rejects.toThrow(
      'The reprint reasons could not be loaded.',
    );
  });
});
