import { platformLibraryName } from '../src/platform-library-name';

describe('tokens', () => {
  it('names the platform library', () => {
    expect(platformLibraryName).toBe('tokens');
  });
});
