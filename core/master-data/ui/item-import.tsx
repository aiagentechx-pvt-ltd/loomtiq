import { useEffect, useRef } from 'react';
import { itemImportLimits } from '@loomtiq/contracts';
import { InlineAlert, SectionCard, Stack } from '@loomtiq/ui/form';
import { AccessDenied, Button, useMessages } from '@loomtiq/ui/shell';
import { ItemFileField } from './item-file-field';
import { ItemFileFormatsFields } from './item-file-formats';
import { ItemImportPreviewView } from './item-import-preview';
import { fileMegabytesMax, type ItemImportApi } from './use-item-file';
import { useItemImport } from './use-item-import';

export interface ItemImportProps {
  api: ItemImportApi;
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  /** Opens the item list, where the created items are. */
  onOpenList: () => void;
}

/** Creates items from a file: template, file, preview, import. */
export function ItemImport({ canSave, ...props }: ItemImportProps) {
  return canSave ? <ImportSteps {...props} /> : <AccessDenied code="AUTH-005" />;
}

function ImportSteps({ api, onOpenList }: Omit<ItemImportProps, 'canSave'>) {
  const t = useMessages();
  const itemImport = useItemImport(api);
  const { createdCount, problem, isSending } = itemImport;
  return (
    <SectionCard
      title={t('item.import.title')}
      headerEnd={
        // A plain link: the API answers with the file, under its own name.
        <a className="lq-code-link" href={api.importTemplateHref} download>
          {t('item.import.template')}
        </a>
      }
    >
      <Stack>
        {createdCount === null ? null : (
          <CreatedNotice count={createdCount} onOpenList={onOpenList} />
        )}
        <ItemFileFormatsFields
          formats={itemImport.formats}
          disabled={isSending || itemImport.isHeld}
          onChange={itemImport.changeFormats}
        />
        <ItemFileField
          fileName={itemImport.fileName}
          hint={t('item.import.limits', {
            rows: itemImportLimits.rowsMax.toLocaleString('en-US'),
            megabytes: fileMegabytesMax,
          })}
          disabled={isSending || itemImport.isHeld}
          onChoose={itemImport.chooseFile}
        />
        {problem === null ? null : <InlineAlert tone="error" title={problem} />}
        <ItemImportPreviewView
          previewState={itemImport.previewState}
          retryPreview={itemImport.retryPreview}
        />
        <div className="lq-actions">
          <Button
            primary
            disabled={!itemImport.canImport}
            busy={isSending}
            onClick={() => void itemImport.importItems()}
          >
            {t('item.import.commit')}
          </Button>
        </div>
      </Stack>
    </SectionCard>
  );
}

/** It takes the focus, because the Import button turns off as the import succeeds. */
function CreatedNotice({
  count,
  onOpenList,
}: { count: number } & Pick<ItemImportProps, 'onOpenList'>) {
  const t = useMessages();
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => notice.current?.focus(), []);
  return (
    <div ref={notice} tabIndex={-1}>
      <InlineAlert
        tone="success"
        title={t('item.import.created', { count })}
        action={{ label: t('item.import.openList'), onClick: onOpenList }}
      />
    </div>
  );
}
