import { useNavigate } from 'react-router';
import { SectionCard, Stack } from '@loomtiq/ui/form';
import { Button, translate } from '@loomtiq/ui/shell';

const WORKLIST_PATH = '/quality/worklist';
const PUT_AWAY_PATH = '/inventory/put-away';
const INBOUND_PATH = '/purchasing/inbound';

/** Where to go after a goods receipt is confirmed. The worklist and put-away need their own right. */
export function ConfirmedNextSteps(props: { canViewWorklist: boolean; canPutAway: boolean }) {
  const navigate = useNavigate();
  return (
    <SectionCard title={translate('purchasing.receiving.nextSteps.title')}>
      <Stack>
        <p>{translate('purchasing.receiving.nextSteps.confirmed')}</p>
        {props.canViewWorklist ? (
          <p>{translate('purchasing.receiving.nextSteps.heldItems')}</p>
        ) : null}
        <div className="lq-page-actions">
          {props.canViewWorklist ? (
            <Button onClick={() => void navigate(WORKLIST_PATH)}>
              {translate('purchasing.receiving.nextSteps.openWorklist')}
            </Button>
          ) : null}
          {props.canPutAway ? (
            <Button onClick={() => void navigate(PUT_AWAY_PATH)}>
              {translate('purchasing.receiving.nextSteps.openPutAway')}
            </Button>
          ) : null}
          <Button onClick={() => void navigate(INBOUND_PATH)}>
            {translate('purchasing.receiving.nextSteps.backToInbound')}
          </Button>
        </div>
      </Stack>
    </SectionCard>
  );
}
