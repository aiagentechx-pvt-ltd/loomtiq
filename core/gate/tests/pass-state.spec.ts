import { passWhereabouts, type PassFacts } from '../domain/pass-state';

const at = (time: string) => new Date(`2026-12-29T${time}:00.000Z`);
const issued: PassFacts = {
  issuedAt: at('14:00'),
  isCancelled: false,
  leftAt: null,
  visit: undefined,
};

describe('where the vehicle of a gate pass is', () => {
  it.each([
    { name: 'issued without a visit', facts: {}, state: 'issued' },
    { name: 'cancelled without a visit', facts: { isCancelled: true }, state: 'cancelled' },
    {
      name: 'on site, also when it came in before the pass was issued',
      facts: { visit: { gateInAt: at('13:00'), gateOutAt: null } },
      state: 'on_site',
    },
    {
      name: 'on site although the pass was cancelled',
      facts: { isCancelled: true, visit: { gateInAt: at('15:00'), gateOutAt: null } },
      state: 'on_site',
    },
    {
      name: 'gone after its visit',
      facts: { visit: { gateInAt: at('15:00'), gateOutAt: at('16:00') } },
      state: 'left',
    },
    { name: 'gone with its dispatch', facts: { leftAt: at('16:00') }, state: 'left' },
  ])('#1810 TC2 is $name', ({ facts, state }) => {
    expect(passWhereabouts({ ...issued, ...facts }).state).toBe(state);
  });

  it('#1810 TC2 leaves out the visit of an earlier part that left before the pass was issued', () => {
    const earlierPart = { gateInAt: at('09:00'), gateOutAt: at('10:00') };

    expect(passWhereabouts({ ...issued, visit: earlierPart })).toEqual({
      state: 'issued',
      gateInAt: null,
      gateOutAt: null,
    });
  });
});
