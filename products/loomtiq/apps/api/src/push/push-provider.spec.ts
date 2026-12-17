import { generateKeyPairSync } from 'node:crypto';
import { FakeProvider, FcmProvider } from '@loomtiq/notify';
import { createPushProvider } from './push-provider';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

describe('createPushProvider', () => {
  it('PUSH-T02 TC4 uses the fake sender when no service account is set', () => {
    expect(createPushProvider(undefined, async () => undefined)).toBeInstanceOf(FakeProvider);
  });

  it('PUSH-T02 uses FCM when a service account is set', () => {
    const settings = {
      serviceAccount: { clientEmail: 'push@demo.example.test', privateKey },
      projectId: 'demo-project',
    };
    expect(createPushProvider(settings, async () => undefined)).toBeInstanceOf(FcmProvider);
  });
});
