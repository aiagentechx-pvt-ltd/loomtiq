import { buildStatusBar, buildSupportEmail } from './build-info';

describe('status bar from the build', () => {
  it('shows the environment label and the version the build was given', () => {
    expect(
      buildStatusBar({ VITE_LOOMTIQ_ENVIRONMENT: 'Staging', VITE_LOOMTIQ_VERSION: '4.12' }),
    ).toEqual({ environment: 'Staging', version: '4.12' });
  });

  it('leaves out a value that is unset or blank', () => {
    expect(
      buildStatusBar({ VITE_LOOMTIQ_VERSION: ' 4.12 ', VITE_LOOMTIQ_ENVIRONMENT: ' ' }),
    ).toEqual({
      version: '4.12',
    });
    expect(buildStatusBar({ VITE_LOOMTIQ_ENVIRONMENT: 'Demo' })).toEqual({ environment: 'Demo' });
  });

  it('shows no status bar when the build gave neither', () => {
    expect(buildStatusBar({ MODE: 'production' })).toBeUndefined();
  });

  it('reads the support email, and leaves it out when blank', () => {
    expect(buildSupportEmail({ VITE_LOOMTIQ_SUPPORT_EMAIL: ' admin@loomtiq.example ' })).toBe(
      'admin@loomtiq.example',
    );
    expect(buildSupportEmail({ VITE_LOOMTIQ_SUPPORT_EMAIL: ' ' })).toBeUndefined();
    expect(buildSupportEmail({})).toBeUndefined();
  });
});
