import { splitOverHolds } from '../domain';

const kilograms = (value: string) => ({ value, unit: 'KGM' });
const hold = (reservationId: string, value: string) => ({
  reservationId,
  quantity: kilograms(value),
});

describe('what the holds of a request give for a dispensing', () => {
  it.each([
    { takes: 'all of it from one hold', holds: [hold('a', '100')], held: [hold('a', '70')] },
    { takes: 'a whole hold', holds: [hold('a', '70')], held: [hold('a', '70')] },
    {
      takes: 'one hold after the other',
      holds: [hold('a', '50'), hold('b', '50'), hold('c', '50')],
      held: [hold('a', '50'), hold('b', '20')],
    },
    {
      takes: 'what the holds do not cover from elsewhere',
      holds: [hold('a', '49.5')],
      held: [hold('a', '49.5')],
      notHeld: kilograms('20.5'),
    },
    {
      takes: 'nothing from a hold that is used up',
      holds: [hold('a', '0')],
      held: [],
      notHeld: kilograms('70'),
    },
  ])('#1505 takes $takes', ({ holds, held, notHeld = null }) => {
    expect(splitOverHolds(kilograms('70'), holds)).toEqual({ held, notHeld });
  });

  it('#1505 does not mix units', () => {
    const other = { reservationId: 'a', quantity: { value: '1', unit: 'LTR' } };
    expect(() => splitOverHolds(kilograms('1'), [other])).toThrow('LTR');
  });
});
