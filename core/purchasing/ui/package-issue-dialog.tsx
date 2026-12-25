import { useState } from 'react';
import {
  packageIssueLimits,
  purchasingLimits,
  type FlagPackageIssueInput,
  type PackageIssueReasons,
} from '@loomtiq/contracts';
import { FormDialog } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { NamedSelect } from './named-select';
import { photoCountText } from './package-issue-list';
import { PhotoPicker, usePhotoList } from './photo-picker';
import type { PhotoUploadResult } from './purchasing-read-api';
import type { FlagPackageIssue } from './use-flag-package-issue';

export interface PackageIssueDialogProps {
  packageCode: string;
  reasons: PackageIssueReasons['rows'];
  uploadPhoto: (file: File) => Promise<PhotoUploadResult>;
  flagging: FlagPackageIssue;
}

/** The flag whose result is not known, as it was sent: it can only be sent again unchanged. */
function HeldFlag(props: { held: FlagPackageIssueInput; reasons: PackageIssueReasons['rows'] }) {
  const { held, reasons } = props;
  const reason = reasons.find(({ code }) => code === held.reasonCode);
  return (
    <p>
      {[reason?.label ?? held.reasonCode, photoCountText(held.photoFileIds.length)]
        .filter((words) => words !== null)
        .join(' · ')}
    </p>
  );
}

/** Asks for the reason and the photos of an issue seen on one package. */
export function PackageIssueDialog(props: PackageIssueDialogProps) {
  const t = useMessages();
  const { reasons, flagging } = props;
  const { held, failed, openPackageId } = flagging;
  const [reasonCode, setReasonCode] = useState('');
  const photos = usePhotoList(props.uploadPhoto, flagging.photoLimit);
  const isIncomplete = reasonCode === '' || photos.uploading;
  return (
    <FormDialog
      open
      title={t('purchasing.packageIssue.title', { code: props.packageCode })}
      confirmLabel={t('purchasing.packageIssue.flag')}
      confirmDisabled={held === null && isIncomplete}
      busy={flagging.isBusy}
      onConfirm={() => void flagging.flag({ reasonCode, photoFileIds: photos.fileIds })}
      onCancel={flagging.closeDialog}
    >
      {failed?.packageId === openPackageId ? <p role="alert">{failed.message}</p> : null}
      {held ? (
        <HeldFlag held={held} reasons={reasons} />
      ) : (
        <>
          <NamedSelect
            labelKey="purchasing.packageIssue.reason"
            value={reasonCode}
            options={reasons.map(({ code, label }) => ({ value: code, label }))}
            onChange={setReasonCode}
          />
          <PhotoPicker
            label={t('purchasing.packageIssue.photos')}
            list={photos}
            limitMessage={t('purchasing.packageIssue.photoLimit', {
              max: packageIssueLimits.photosPerIssueMax,
              receiptMax: purchasingLimits.photosPerReceiptMax,
            })}
          />
        </>
      )}
    </FormDialog>
  );
}
