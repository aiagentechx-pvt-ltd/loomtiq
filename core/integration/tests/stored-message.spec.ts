import { storedMessage } from '../application/stored-message';

describe('a message for its column', () => {
  it('#497 TC3 is cut to 1000 characters, and never inside one', () => {
    const message = storedMessage('😀'.repeat(1_200));
    expect(message).toBe('😀'.repeat(1_000));
  });

  it.each(['', '  \n ', '\u0000'])('#497 TC3 is null when it says nothing (%j)', (blank) => {
    expect(storedMessage(blank)).toBeNull();
  });
});
