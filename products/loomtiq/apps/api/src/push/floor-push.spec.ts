import {
  createNotifier,
  InMemoryConsentStore,
  InMemoryIdempotencyStore,
  InMemoryTemplateRepository,
  type ChannelProvider,
  type ProviderRequest,
} from '@loomtiq/notify';
import {
  FLOOR_PUSH_MESSAGE_TYPE,
  PUSH_PAYLOAD_FIELD,
  sendFloorPush,
  unitIdsAboveBranch,
  type FloorPushEvent,
} from './floor-push';

const TENANT = '019e0000-0000-7000-8000-00000000a001';

const event: FloorPushEvent = {
  tenantId: TENANT,
  branchId: '019e0000-0000-7000-8000-00000000b001',
  permissionKey: 'gate.check-in.save',
  eventKey: 'vehicle_arrived',
  eventId: '019e0000-0000-7000-8000-00000000c001',
  variables: { vehicle: 'KA-01-1234' },
  screen: 'gate.arrivals',
};

function harness(templateBody = 'Vehicle {{vehicle}} is at the gate') {
  const sent: ProviderRequest[] = [];
  const provider: ChannelProvider = {
    send: (request) => {
      sent.push(request);
      return Promise.resolve({ providerMessageId: `m${sent.length}` });
    },
  };
  const templates = new InMemoryTemplateRepository().add({
    tenantId: TENANT,
    key: 'push.vehicle_arrived',
    language: 'en',
    channel: 'push',
    subject: 'At the gate',
    body: templateBody,
  });
  const notifier = createNotifier({
    providers: { push: provider },
    templates,
    consent: new InMemoryConsentStore(),
    idempotency: new InMemoryIdempotencyStore(),
    routes: { [FLOOR_PUSH_MESSAGE_TYPE]: { channels: ['push'] } },
  });
  const recipients = new Map([
    ['user-asha', ['token-a1', 'token-a2']],
    ['user-ravi', ['token-r1']],
  ]);
  return { sent, deps: { notifier, recipients: () => Promise.resolve(recipients) } };
}

describe('floor push (PUSH-T04a)', () => {
  it('PUSH-T04a TC2 sends one push per registered device with the text and the screen', async () => {
    const { sent, deps } = harness();

    await sendFloorPush(deps, event);

    expect(sent.map((request) => request.to).sort()).toEqual(['token-a1', 'token-a2', 'token-r1']);
    expect(sent[0]).toMatchObject({
      subject: 'At the gate',
      body: 'Vehicle KA-01-1234 is at the gate',
      [PUSH_PAYLOAD_FIELD]: { screen: 'gate.arrivals' },
    });
  });

  it('PUSH-T04a TC2 the same event again sends nothing new', async () => {
    const { sent, deps } = harness();

    await sendFloorPush(deps, event);
    await sendFloorPush(deps, event);

    expect(sent).toHaveLength(3);
  });

  it('PUSH-T04a TC2 nobody to tell sends nothing and does not fail', async () => {
    const { sent, deps } = harness();

    await sendFloorPush({ ...deps, recipients: () => Promise.resolve(new Map()) }, event);

    expect(sent).toEqual([]);
  });

  it('PUSH-T04a TC3 a missing message text throws and names it, and sends nothing', async () => {
    const { sent, deps } = harness();

    await expect(sendFloorPush(deps, { ...event, eventKey: 'unknown_event' })).rejects.toThrow(
      'push.unknown_event.title',
    );
    expect(sent).toEqual([]);
  });

  it('PUSH-T04a TC3 a missing variable throws and names it', async () => {
    const { deps } = harness('Vehicle {{vehicle}} at {{gate}}');

    await expect(sendFloorPush(deps, event)).rejects.toThrow('template_variable_missing:gate');
  });
});

describe('units above a branch (PUSH-T04e)', () => {
  const branchId = '019e0000-0000-7000-8000-0000000b0001';
  const regionId = '019e0000-0000-7000-8000-0000000c0001';

  it('PUSH-T04e TC3 reads the path on the branch business date at the clock time, without the branch', async () => {
    const at = new Date('2026-12-16T20:00:00Z');
    const asked: { at?: Date; asOf?: string } = {};
    const reads = {
      businessToday: async (_branch: string, when: Date) => {
        asked.at = when;
        return '2026-12-17';
      },
      unitPath: async (_branch: string, asOf: string) => {
        asked.asOf = asOf;
        return [{ id: branchId }, { id: regionId }];
      },
    };

    expect(await unitIdsAboveBranch({ branchId, at }, reads)).toEqual([regionId]);
    expect(asked).toEqual({ at, asOf: '2026-12-17' });
  });
});
