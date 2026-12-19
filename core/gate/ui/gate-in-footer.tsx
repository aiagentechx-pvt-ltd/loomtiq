import { useId } from 'react';
import { Button, DisabledReason, Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

const NO_DOCK = 'none';
const DOCK_SELECT_WIDTH_PX = 200;

// kit gap: KIT-14 (split sticky actions, select width)
const footerStyle = { flexWrap: 'wrap', justifyContent: 'space-between' } as const;
const dockSelectStyle = { flex: `0 1 ${String(DOCK_SELECT_WIDTH_PX)}px` } as const;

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
  const rejectReasonId = useId();
  const dockReasonId = useId();
  return (
    <div className="lq-sticky-actions" style={footerStyle}>
      <div className="lq-disabled-reason">
        <Button danger disabled aria-describedby={rejectReasonId}>
          {t('gate.reject.label')}
        </Button>
        <span id={rejectReasonId} className="lq-disabled-reason-text">
          {t('gate.reject.reason')}
        </span>
      </div>
      <div className="lq-chip-list">
        <div className="lq-disabled-reason">
          <span className="lq-section-note" aria-hidden="true">
            {t('gate.dock.label')}
          </span>
          <div style={dockSelectStyle}>
            <Select
              aria-label={t('gate.dock.label')}
              aria-describedby={dockReasonId}
              disabled
              value={NO_DOCK}
              options={[{ value: NO_DOCK, label: t('gate.dock.none') }]}
            />
          </div>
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
      </div>
    </div>
  );
}
