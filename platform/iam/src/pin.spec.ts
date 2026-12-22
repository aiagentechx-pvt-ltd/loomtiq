import { generatePin, isWeakPin, verifyPinHash } from './pin.js';
import { hashPassword } from './password-hash.js';

// Each check runs scrypt at the production cost, twice: the real one and a timing dummy.
const SCRYPT_TEST_TIMEOUT_MS = 30_000;

describe('PIN', () => {
  it('IAM-D04 a generated PIN has exactly the asked number of digits', () => {
    expect(generatePin(6)).toMatch(/^\d{6}$/);
    expect(generatePin(4)).toMatch(/^\d{4}$/);
  });

  it('IAM-F03 TC3 a PIN of one repeated digit or a plain run is weak', () => {
    for (const weak of ['0000', '7777', '1234', '4321', '0123', '123456', '654321']) {
      expect(isWeakPin(weak), weak).toBe(true);
    }
  });

  it('IAM-F03 TC3 a PIN that is neither repeated nor a plain run is not weak', () => {
    for (const fine of ['1235', '1243', '2580', '9012', '121212', '4739']) {
      expect(isWeakPin(fine), fine).toBe(false);
    }
  });

  it(
    'IAM-D04 TC6 is hashed with the password scheme and checks with it',
    async () => {
      const hash = await hashPassword('123456');
      expect(hash.startsWith('scrypt$')).toBe(true);
      expect(await verifyPinHash({ stored: hash, pin: '123456', skip: false })).toBe(true);
      expect(await verifyPinHash({ stored: hash, pin: '123457', skip: false })).toBe(false);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );
});
