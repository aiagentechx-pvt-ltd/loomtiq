import { useRef, useState } from 'react';
import type { PackingListCommitResult, SupplierPortalHome } from '@loomtiq/contracts';
import { Button, InlineAlert, Steps } from '@loomtiq/ui/form';
import { PageHeader, useMessages } from '@loomtiq/ui/shell';
import { PackingListUpload } from './packing-list-upload';
import type { PurchasingPackingListApi } from './purchasing-read-api';
import type { SupplierPortalApi } from './supplier-portal-api';

export interface SupplierPackingListScreenProps {
  api: SupplierPortalApi;
  /** The signed-in supplier; its id fills the form but is never sent (the server takes it from the user). */
  supplier: SupplierPortalHome['supplier'];
  onOpenGatePass: (expectedReceiptId: string) => void;
  onCancel: () => void;
}

const stepKeys = ['download', 'upload', 'check', 'submit', 'gatePass'] as const;

/** The upload talks to the buyer port; the portal client takes the same requests without a supplier. */
function withoutSupplier(api: SupplierPortalApi): PurchasingPackingListApi {
  return {
    packingListTemplate: () => api.packingListTemplate(),
    // The server takes the supplier from the signed-in user, so it is dropped here, never validated.
    previewPackingList: ({ request: { supplierId: _supplierId, ...request }, file }) =>
      api.previewPackingList({ request, file }),
    commitPackingList: ({ request: { supplierId: _supplierId, ...request }, file }) =>
      api.commitPackingList({ request, file }),
  };
}

type StepState = 'done' | 'current' | 'waiting';
type Stage = 'upload' | 'check' | 'gatePass';

/** Submit is one click that moves straight to the gate pass, so it is never current. */
const stateByStage: Record<Stage, readonly StepState[]> = {
  upload: ['waiting', 'current', 'waiting', 'waiting', 'waiting'],
  check: ['done', 'done', 'current', 'waiting', 'waiting'],
  gatePass: ['done', 'done', 'done', 'done', 'current'],
};

function PackingListSteps({ stage }: { stage: Stage }) {
  const t = useMessages();
  return (
    <nav aria-label={t('purchasing.supplierPackingList.steps')}>
      <Steps
        steps={stepKeys.map((key, index) => ({
          key,
          label: t(`purchasing.supplierPackingList.step.${key}`),
          state: stateByStage[stage][index] ?? 'waiting',
        }))}
      />
    </nav>
  );
}

/** Template, upload, check and submit of one packing list for the signed-in supplier, then its gate pass. */
export function SupplierPackingListScreen(props: SupplierPackingListScreenProps) {
  const t = useMessages();
  const [result, setResult] = useState<PackingListCommitResult | null>(null);
  const [stage, setStage] = useState<'upload' | 'check'>('upload');
  const submitted = useRef(false);
  return (
    <>
      <PageHeader
        titleKey="purchasing.supplierPackingList.title"
        titleVars={{ supplier: props.supplier.name }}
      />
      <PackingListSteps stage={result ? 'gatePass' : stage} />
      {result ? (
        <>
          <InlineAlert
            tone="success"
            title={t('purchasing.supplierPackingList.submitted', { number: result.number })}
          />
          <Button
            primary
            onClick={() => {
              props.onOpenGatePass(result.expectedReceiptId);
            }}
          >
            {t('purchasing.supplierPackingList.gatePass')}
          </Button>
        </>
      ) : (
        <PackingListUpload
          api={withoutSupplier(props.api)}
          suppliers={[]}
          fixedSupplierId={props.supplier.id}
          open
          onClose={() => {
            if (!submitted.current) props.onCancel();
          }}
          onImported={(imported) => {
            submitted.current = true;
            setResult(imported);
          }}
          onStage={setStage}
        />
      )}
    </>
  );
}
