import { useId } from 'react';
import { ActionBar, Button, DisabledReason, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const NO_DOCK = 'none';

/**
 * The card's footer as the mockup draws it: Reject vehicle, Assign dock and Gate in. No reject
 * command and no docks exist yet, so those two are turned off, each with its reason in view.
 */
export function GateInFooter(props: {
  busy: boolean;
  /** Why Gate in waits, such as photos still uploading; none when it may be pressed. */
  waitReason?: string;
  onGateIn: () => void;
}) {
  const t = useMessages();
  const dockReasonId = useId();
  return (
    <ActionBar
      start={
        <DisabledReason danger reason={t('gate.reject.reason')}>
          {t('gate.reject.label')}
        </DisabledReason>
      }
    >
      <div className="lq-disabled-reason">
        <span className="lq-section-note" aria-hidden="true">
          {t('gate.dock.label')}
        </span>
        <Select
          aria-label={t('gate.dock.label')}
          aria-describedby={dockReasonId}
          width="compact"
          disabled
          value={NO_DOCK}
          options={[{ value: NO_DOCK, label: t('gate.dock.none') }]}
        />
        <span id={dockReasonId} className="lq-disabled-reason-text">
          {t('gate.dock.reason')}
        </span>
      </div>
      {props.waitReason ? (
        <DisabledReason primary reason={props.waitReason}>
          {t('gate.in.submit')}
        </DisabledReason>
      ) : (
        <Button primary disabled={props.busy} onClick={props.onGateIn}>
          {t('gate.in.submit')}
        </Button>
      )}
    </ActionBar>
  );
}
