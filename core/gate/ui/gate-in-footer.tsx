import { useId, type ReactNode } from 'react';
import { ActionBar, Button, DisabledReason, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const NO_DOCK = 'none';

/**
 * Assign dock, turned off with its reason in view: the branch has no docks, or they could not be
 * read. The page says the second once, with its retry, so here the select names it and no more.
 */
function NoDocks({ hasReadFailed }: { hasReadFailed: boolean }) {
  const t = useMessages();
  const dockReasonId = useId();
  return (
    <div className="lq-disabled-reason">
      <span className="lq-section-note" aria-hidden="true">
        {t('gate.dock.label')}
      </span>
      <Select
        aria-label={t('gate.dock.label')}
        aria-describedby={hasReadFailed ? undefined : dockReasonId}
        width="compact"
        disabled
        value={NO_DOCK}
        options={[
          { value: NO_DOCK, label: t(hasReadFailed ? 'gate.dock.notRead' : 'gate.dock.none') },
        ]}
      />
      {hasReadFailed ? null : (
        <span id={dockReasonId} className="lq-disabled-reason-text">
          {t('gate.dock.reason')}
        </span>
      )}
    </div>
  );
}

/**
 * The card's footer: Assign dock and Gate in. Reject vehicle, which the mockup draws here, is on the
 * Hold vehicle card.
 */
export function GateInFooter(props: {
  busy: boolean;
  /** Why Gate in waits, such as photos still uploading; none when it may be pressed. */
  waitReason?: string;
  /** The choice of a dock; without it the footer says that there are none. */
  dockSelect?: ReactNode;
  /** The docks could not be read, so the footer does not say that there are none. */
  hasDocksReadFailed?: boolean;
  onGateIn: () => void;
}) {
  const t = useMessages();
  return (
    <ActionBar start={null}>
      {props.dockSelect ?? <NoDocks hasReadFailed={props.hasDocksReadFailed ?? false} />}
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
