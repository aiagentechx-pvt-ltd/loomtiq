import { useNavigate } from 'react-router';
import { Button, translate } from '@loomtiq/ui/shell';

const WORKLIST_PATH = '/quality/worklist';
const STOCK_PATH = '/inventory/stock';

/** Where to go after a decision. Stock is offered only when the decision moved stock. */
export function AfterDecisionLinks({ movementId, canViewStock }: {
  movementId: string | null;
  canViewStock: boolean;
}) {
  const navigate = useNavigate();
  return (
    <nav aria-label={translate('quality.disposition.nextSteps')}>
      <Button onClick={() => void navigate(WORKLIST_PATH)}>
        {translate('quality.disposition.backToWorklist')}
      </Button>
      {movementId !== null && canViewStock ? (
        <Button onClick={() => void navigate(STOCK_PATH)}>
          {translate('quality.disposition.openStock')}
        </Button>
      ) : null}
    </nav>
  );
}
