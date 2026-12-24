import { WriteError } from '@loomtiq/write';
import { assertSameIds } from '../api/request';

describe('an address and its body', () => {
  it('#494 TC2 agree when every id of the address is in the body', () => {
    expect(() => {
      assertSameIds({ connectionId: 'a', state: 'on' }, { connectionId: 'a' });
    }).not.toThrow();
  });

  it.each([[{ connectionId: 'b' }], [{}], [null], ['a']])(
    '#494 TC2 are refused when the body is %j',
    (body) => {
      expect(() => {
        assertSameIds(body, { connectionId: 'a' });
      }).toThrow(WriteError);
    },
  );
});
