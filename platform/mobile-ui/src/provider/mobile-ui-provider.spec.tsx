import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { floorDensity, loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider, useMobileUi } from './mobile-ui-provider';

function Wrapper({ children }: { children: ReactNode }) {
  return <MobileUiProvider>{children}</MobileUiProvider>;
}

it('F03b-1 TC4 the provider colours equal the tokens light scheme', async () => {
  const { result } = await renderHook(() => useMobileUi(), { wrapper: Wrapper });
  expect(result.current.colours).toEqual(loomtiqTheme.light);
  expect(result.current.density).toEqual(floorDensity);
});

it('F03b-1 the hook names the missing provider', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(renderHook(() => useMobileUi())).rejects.toThrow('outside MobileUiProvider');
});
