import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

export type ApprovalTrailStepKind = 'submitted' | 'approved' | 'sentBack' | 'waiting';

export type ApprovalTrailStepState = 'done' | 'current' | 'upcoming';

export interface ApprovalTrailStep {
  key: string;
  kind: ApprovalTrailStepKind;
  /** Caller-formatted person line; for submitted it is the name in "Submitted by …". */
  person: string;
  /** Caller-formatted instant or due time; shown when the step needs it. */
  at?: string;
  state: ApprovalTrailStepState;
  /** When the step is current and waiting, true if the viewer is its approver. */
  yours?: boolean;
}

const sentBackKey: MessageKey = 'form.approvalTrail.sentBack';
const approvedKey: MessageKey = 'form.approvalTrail.approved';
const waitingKey: MessageKey = 'form.approvalTrail.waiting';
const waitingOnYouKey: MessageKey = 'form.approvalTrail.waitingOnYou';

function stepLead(step: ApprovalTrailStep, message: ReturnType<typeof useMessages>): string {
  switch (step.kind) {
    case 'submitted':
      return message('form.approvalTrail.submitted', { name: step.person });
    case 'approved':
      return step.at
        ? message('form.approvalTrail.approvedAt', { at: step.at })
        : message(approvedKey);
    case 'sentBack':
      return message(sentBackKey);
    case 'waiting':
      return step.state === 'current' && step.yours
        ? message(waitingOnYouKey)
        : message(waitingKey);
    default: {
      const unknownKind: never = step.kind;
      throw new Error(`Approval trail step kind ${String(unknownKind)} has no wording.`);
    }
  }
}

function personSubline(step: ApprovalTrailStep): string | undefined {
  if (step.kind === 'submitted') {
    return undefined;
  }
  if (step.kind === 'approved' && step.at) {
    return step.person;
  }
  if (step.person.trim() === '') {
    return undefined;
  }
  return step.person;
}

function atSubline(step: ApprovalTrailStep): string | undefined {
  if (step.kind === 'submitted') {
    return step.at;
  }
  if (step.kind === 'approved' && step.at) {
    return undefined;
  }
  return step.at;
}

/**
 * Ordered approval steps with a person and time the caller formats. The state is a word on each
 * step, never colour alone, and the current step carries `aria-current="step"`.
 */
export function ApprovalTrail({ steps }: { steps: readonly ApprovalTrailStep[] }) {
  const message = useMessages();
  return (
    <ol className="lq-approval-trail" role="list">
      {steps.map((step) => {
        const person = personSubline(step);
        const at = atSubline(step);
        return (
          <li key={step.key} className="lq-approval-trail-item">
            <span
              className="lq-approval-trail-lead"
              aria-current={step.state === 'current' ? 'step' : undefined}
            >
              {stepLead(step, message)}
            </span>
            {person ? <p className="lq-approval-trail-sub">{person}</p> : null}
            {at ? <p className="lq-approval-trail-sub">{at}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}
