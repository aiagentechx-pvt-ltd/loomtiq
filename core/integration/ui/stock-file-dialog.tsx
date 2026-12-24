import { stockSnapshotHeaders } from '@loomtiq/contracts';
import { FormDialog, LockedFields, PlainDateField, Stack, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CheckProblem } from './check-problem';
import type { IntegrationApi } from './integration-api';
import { StockFileField } from './stock-file-field';
import { StockFilePreview } from './stock-file-preview';
import type { CheckCommands } from './use-check-commands';
import { useStockFileUpload } from './use-stock-file-upload';

export interface StockFileDialogProps {
  api: Pick<IntegrationApi, 'previewStockSnapshot'>;
  connectionId: string;
  commands: CheckCommands;
  onCancel: () => void;
}

/** Takes the external system's stock file and the time it was read, shows its problems, and imports it. */
export function StockFileDialog({ api, connectionId, commands, onCancel }: StockFileDialogProps) {
  const t = useMessages();
  const upload = useStockFileUpload(api, connectionId, commands.dropRefusal);
  const { draft, changeTakenAt } = upload;
  return (
    <FormDialog
      open
      title={t('integration.stockFile.title')}
      confirmLabel={t('integration.stockFile.import')}
      confirmDisabled={!upload.isClean || commands.sendAgain !== null}
      busy={commands.isBusy}
      onConfirm={() => {
        const input = upload.importCommandOf();
        if (input !== null) {
          void commands.run({ kind: 'import', input });
        }
      }}
      onCancel={onCancel}
    >
      <Stack gap="small">
        <CheckProblem commands={commands} />
        <LockedFields isLocked={commands.isLocked}>
          <PlainDateField
            labelKey="integration.stockFile.date"
            name="takenOn"
            required
            value={draft.date}
            onChange={(date) => changeTakenAt({ date: date ?? '' })}
          />
          <TextField
            labelKey="integration.stockFile.time"
            name="takenAtTime"
            required
            value={draft.time}
            error={upload.timeProblem}
            hint={t('integration.stockFile.timeHint', { timeZone: upload.timeZone })}
            onChange={(time) => changeTakenAt({ time: time.trim() })}
            onBlur={upload.leaveTime}
          />
          <StockFileField file={upload.file} error={upload.fileProblem} onChoose={upload.choose} />
        </LockedFields>
        <p className="lq-section-note">
          {t('integration.stockFile.headings', stockSnapshotHeaders)}
        </p>
        <StockFilePreview upload={upload} />
      </Stack>
    </FormDialog>
  );
}
