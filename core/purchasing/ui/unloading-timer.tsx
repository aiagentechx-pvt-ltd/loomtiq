import { useState, type ReactNode } from 'react';
import { Button, FormDialog, InlineAlert, StatusChip, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { formatDuration, useWorkedSeconds, type UnloadingTimer } from './use-unloading-timer';

export interface UnloadingTimerViewProps {
  timer: UnloadingTimer;
  /** A confirmed receipt keeps the worked time but takes no more actions. */
  confirmed: boolean;
  /** Drawn at the start of the row, such as the vehicle tab. */
  leading?: ReactNode;
}

const stateTones = {
  running: 'primary',
  paused: 'warning',
  completed: 'success',
} as const;

function PauseDialog(props: {
  open: boolean;
  busy: boolean;
  onPause: (reason: string) => void;
  onCancel: () => void;
}) {
  const t = useMessages();
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      open={props.open}
      title={t('purchasing.unloading.pauseTitle')}
      confirmLabel={t('purchasing.unloading.pause')}
      confirmDisabled={reason.trim() === ''}
      busy={props.busy}
      onConfirm={() => props.onPause(reason)}
      onCancel={props.onCancel}
    >
      <TextField
        name="pauseReason"
        labelKey="purchasing.unloading.pauseReason"
        value={reason}
        onChange={setReason}
        required
      />
    </FormDialog>
  );
}

/** Start, pause with a reason, resume and complete the unloading, with the time worked. */
export function UnloadingTimerView({ timer, confirmed, leading }: UnloadingTimerViewProps) {
  const t = useMessages();
  const [pauseOpen, setPauseOpen] = useState(false);
  const { unloading, busy, error, run } = timer;
  const workedSeconds = useWorkedSeconds(unloading);
  const { state } = unloading;
  const open = !confirmed && state !== 'completed';
  return (
    <div className="lq-heading-row">
      {leading === undefined ? null : <div className="lq-grow">{leading}</div>}
      {state === 'not_started' ? null : (
        <StatusChip tone={stateTones[state]} dot>
          {t(`purchasing.unloading.state.${state}`)}{' '}
          <span role="timer" aria-label={t('purchasing.unloading.timerLabel')}>
            {formatDuration(workedSeconds)}
          </span>
        </StatusChip>
      )}
      {open && state === 'not_started' ? (
        <Button primary busy={busy} onClick={() => void run('start')}>
          {t('purchasing.unloading.start')}
        </Button>
      ) : null}
      {open && state === 'running' ? (
        <Button disabled={busy} onClick={() => setPauseOpen(true)}>
          {t('purchasing.unloading.pause')}
        </Button>
      ) : null}
      {open && state === 'paused' ? (
        <Button disabled={busy} onClick={() => void run('resume')}>
          {t('purchasing.unloading.resume')}
        </Button>
      ) : null}
      {open && state !== 'not_started' ? (
        <Button disabled={busy} onClick={() => void run('complete')}>
          {t('purchasing.unloading.complete')}
        </Button>
      ) : null}
      {error ? <InlineAlert tone="error" title={error} /> : null}
      <PauseDialog
        open={pauseOpen}
        busy={busy}
        onPause={(reason) => {
          setPauseOpen(false);
          void run('pause', reason);
        }}
        onCancel={() => setPauseOpen(false)}
      />
    </div>
  );
}
