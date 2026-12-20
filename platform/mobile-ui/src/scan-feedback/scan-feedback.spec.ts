import { Vibration } from 'react-native';
import { scanAccepted, scanRefused } from './scan-feedback';

afterEach(() => jest.restoreAllMocks());

it('MUI-FA04 TC4 an accepted scan and a refused scan vibrate with different patterns', () => {
  const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined);
  scanAccepted();
  scanRefused();
  expect(vibrate).toHaveBeenCalledTimes(2);
  const [acceptedPattern] = vibrate.mock.calls[0];
  const [refusedPattern] = vibrate.mock.calls[1];
  expect(acceptedPattern).not.toEqual(refusedPattern);
});
