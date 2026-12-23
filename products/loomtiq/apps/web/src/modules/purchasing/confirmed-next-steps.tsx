import { useNavigate } from 'react-router';
import { SectionCard, Stack } from '@loomtiq/ui/form';
import { Button, translate } from '@loomtiq/ui/shell';

const WORKLIST_PATH = '/quality/worklist';
const PUT_AWAY_PATH = '/inventory/put-away';
const INBOUND_PATH = '/purchasing/inbound';

/** Where to go after a goods receipt is confirmed. A screen is offered only to a person who may open it. */
export function ConfirmedNextSteps(props: { canViewWorklist: boolean; canPutAway: boolean }) {
  const navigate = useNavigate();
  return (
    <SectionCard title={translate('purchasing.next.title')}>
      <Stack>
        <p>{translate('purchasing.next.confirmed')}</p>
        {props.canViewWorklist ? <p>{translate('purchasing.next.heldItems')}</p> : null}
        <div className="lq-page-actions">
          {props.canViewWorklist ? (
            <Button onClick={() => void navigate(WORKLIST_PATH)}>
              {translate('purchasing.next.openWorklist')}
            </Button>
          ) : null}
          {props.canPutAway ? (
            <Button onClick={() => void navigate(PUT_AWAY_PATH)}>
              {translate('purchasing.next.openPutAway')}
            </Button>
          ) : null}
          <Button onClick={() => void navigate(INBOUND_PATH)}>
            {translate('purchasing.next.backToInbound')}
          </Button>
        </div>
      </Stack>
    </SectionCard>
  );
}
