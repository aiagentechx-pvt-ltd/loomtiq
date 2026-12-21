import { platformLibraryName } from '../src/index';

describe('mobile-kit', () => {
  it('names the platform library', () => {
    expect(platformLibraryName).toBe('mobile-kit');
  });
});
