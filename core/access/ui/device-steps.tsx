import { ProcessLane } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The three steps from adding a device to staff signing in on it. */
export function DeviceSteps() {
  const t = useMessages();
  return (
    <section className="lq-list-card" aria-labelledby="device-steps-title">
      <h2 id="device-steps-title" style={{ margin: 0, padding: '16px 16px 0', fontSize: 16 }}>
        {t('access.devices.steps.title')}
      </h2>
      <div style={{ padding: 16 }}>
        <ProcessLane
          steps={[
            {
              key: 'add',
              label: t('access.devices.steps.add.title'),
              description: t('access.devices.steps.add.body'),
            },
            {
              key: 'enter',
              label: t('access.devices.steps.enter.title'),
              description: t('access.devices.steps.enter.body'),
            },
            {
              key: 'sign-in',
              label: t('access.devices.steps.signIn.title'),
              description: t('access.devices.steps.signIn.body'),
            },
          ]}
        />
      </div>
    </section>
  );
}
