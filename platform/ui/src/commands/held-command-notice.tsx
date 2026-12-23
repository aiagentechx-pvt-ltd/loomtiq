import { Button } from '../components/controls';
import { InlineAlert } from '../components/feedback';
import { useBranchClock, useMessages } from '../provider/use-ui';
import type { HeldCommandOffer } from './use-held-command';

export interface HeldCommandNoticeProps {
  /** From `useHeldCommand`. Null draws nothing. */
  offer: HeldCommandOffer | null;
  /** Names what was sent, such as a vehicle, when the screen itself does not. */
  subject?: string;
  /** What sending it again does that the person would not expect. Not shown once it can no longer be sent. */
  note?: string;
  isBusy: boolean;
  /** Sends the held command again. */
  onSendAgain: () => void;
  /** Drops the offer, from `useHeldCommand`. */
  onDrop: () => void;
}

function withSubject(subject: string | undefined, words: string): string {
  return subject ? `${subject} · ${words}` : words;
}

/**
 * Offers the command a person sent earlier on this screen without learning its result: after a
 * reload, a reopened tab or a new sign-in. One that can no longer be sent is only named, so that the
 * person checks whether it was saved.
 */
export function HeldCommandNotice(props: HeldCommandNoticeProps) {
  const { offer, subject, note, isBusy } = props;
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  if (offer === null) {
    return null;
  }
  const time = formatDateTime(offer.sentAt);
  if (offer.kind === 'cannotSend') {
    return (
      <InlineAlert
        tone="warning"
        title={t('form.held.cannotSend.title', { time })}
        description={withSubject(subject, t('form.held.checkFirst'))}
        onDismiss={props.onDrop}
      />
    );
  }
  // Dropping it does not undo it: the person who enters it again has to check first.
  const detail = [t('form.held.detail'), note, t('form.held.checkFirst')]
    .filter((sentence) => sentence !== undefined)
    .join(' ');
  return (
    <InlineAlert
      tone="warning"
      title={t('form.held.title', { time })}
      description={withSubject(subject, detail)}
      end={
        <div className="lq-row-actions">
          <Button primary size="small" busy={isBusy} onClick={props.onSendAgain}>
            {t('form.held.sendAgain')}
          </Button>
          <Button size="small" disabled={isBusy} onClick={props.onDrop}>
            {t('form.held.drop')}
          </Button>
        </div>
      }
    />
  );
}
