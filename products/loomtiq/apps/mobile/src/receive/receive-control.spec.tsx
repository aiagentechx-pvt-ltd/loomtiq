import { act, renderHook } from '@testing-library/react-native';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import { useUnloadingControl } from './receive-control';
import type { useUnloadingAction } from './use-unloading-action';

type Action = ReturnType<typeof useUnloadingAction>;
type State = GoodsReceiptDetail['unloading']['state'];

const idle: Action = {
  send: () => Promise.resolve(),
  sending: false,
  notice: undefined,
  unansweredAction: undefined,
};

const controlFor = (state: State) =>
  renderHook(
    ({ now }: { now: State }) =>
      useUnloadingControl({
        state: now,
        freshness: { kind: 'fresh' },
        action: idle,
        connection: 'online',
      }),
    { initialProps: { now: state } },
  );

it('APP-FA09 TC2 the reasons of a pause close by themselves when the unloading state changes', async () => {
  const control = await controlFor('running');
  await act(async () => control.result.current.trailing.onPress?.());
  expect(control.result.current.asking).toBe(true);
  await control.rerender({ now: 'paused' });
  expect(control.result.current.asking).toBe(false);
  await control.rerender({ now: 'running' });
  expect(control.result.current.asking).toBe(false);
});

it('APP-FA09 TC2 the header button is the glyph of what a press does', async () => {
  expect((await controlFor('running')).result.current.trailing).toMatchObject({
    glyph: 'pause',
    labelKey: 'floor.receive.pause',
  });
  expect((await controlFor('paused')).result.current.trailing).toMatchObject({
    glyph: 'resume',
    labelKey: 'floor.receive.resume',
  });
});
