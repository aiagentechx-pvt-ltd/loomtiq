import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { bodyOf, held, networkFailure, postsTo } from '../testing/field-app-frame';
import {
  BUSINESS_DATE,
  NEXT_BUSINESS_DATE,
  dateOf,
  dispenseReady,
  dispensedTo,
  pressSend,
  renderDispense,
  sendOffReason,
  serverAnswers,
} from './dispense-test-kit';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const today = dateOf(BUSINESS_DATE);
const tomorrow = dateOf(NEXT_BUSINESS_DATE);

it('#1978 TC1 a dispensing sent after midnight on a screen opened before it carries the new date', async () => {
  const calls = serverAnswers({ dates: [today, tomorrow], posts: [dispensedTo('17.5')] });
  await renderDispense();
  await dispenseReady();
  await pressSend();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC3 a dispensing without an answer from before midnight goes again after it with its first id and date', async () => {
  const calls = serverAnswers({
    dates: [today, today, tomorrow],
    posts: [networkFailure, dispensedTo('17.5')],
  });
  await renderDispense();
  await dispenseReady();
  await pressSend();
  await screen.findByText(translate('production.dispense.sendFailed'));
  await pressSend();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(first?.['businessDate']).toBe(BUSINESS_DATE);
});

it('#1978 TC4 when the date cannot be read at the send nothing is sent, until Try again reads it', async () => {
  const calls = serverAnswers({
    dates: [today, networkFailure, tomorrow],
    posts: [dispensedTo('17.5')],
  });
  await renderDispense();
  await dispenseReady();
  await pressSend();
  await waitFor(() => expect(sendOffReason()).toBe(translate('floor.receive.off.dateFailed')));
  expect(postsTo(calls)).toHaveLength(0);
  await fireEvent.press(screen.getByRole('button', { name: translate('floor.putaway.tryAgain') }));
  await waitFor(() => expect(sendOffReason()).toBeUndefined());
  await pressSend();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC4 a dispensing whose screen is left while the date is read is not sent', async () => {
  const slow = held();
  const calls = serverAnswers({ dates: [today, slow.answer] });
  const { back } = await renderDispense();
  await dispenseReady();
  await pressSend();
  await back();
  await act(async () => slow.release(tomorrow()));
  expect(postsTo(calls)).toHaveLength(0);
});
