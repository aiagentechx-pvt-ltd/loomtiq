import { DataText, FieldButton, FieldCard, MessageText, PickRow } from '@loomtiq/mobile-ui';
import { NoticeCard } from '../commands/notice-card';
import { PhotoRows, PhotoTaker } from './flag-photos';
import type { FlagControl, StartedFlag } from './use-flag-control';

/** What the last flag was told, and the way to send it again. Its package is named here when its card is not on show. */
function FlagAnswer({ control }: { control: FlagControl }) {
  const { flagNotice, sendAgain, sendAgainOffKey, startedFlag } = control;
  return (
    <>
      {flagNotice !== undefined && startedFlag.flag === undefined && (
        <MessageText
          messageKey="floor.receive.flag.about"
          values={{ code: flagNotice.packageCode }}
          variant="support"
        />
      )}
      {flagNotice !== undefined && <NoticeCard notice={flagNotice.notice} />}
      {sendAgain !== undefined && (
        <FieldButton
          labelKey="floor.receive.flag.sendAgain"
          onPress={sendAgain}
          offReasonKey={sendAgainOffKey}
        />
      )}
    </>
  );
}

/** What can still be done to a started flag before it is sent. */
function StartedFlagActions({ control, started }: { control: FlagControl; started: StartedFlag }) {
  const { startedFlag, send, sendOffKey } = control;
  const { photos, cameraOpen, cameraRefused, openCamera, closeCamera, refuseCamera, giveUp } =
    startedFlag;
  if (cameraOpen) {
    return (
      <PhotoTaker
        onTaken={(photo) => {
          photos.add(photo);
          closeCamera();
        }}
        onRefused={refuseCamera}
        close={closeCamera}
      />
    );
  }
  return (
    <>
      <PhotoRows photos={photos.photos} remove={photos.remove} />
      {cameraRefused && <MessageText messageKey="floor.receive.flag.photoRefused" />}
      <FieldButton
        labelKey="floor.receive.flag.photoAdd"
        onPress={openCamera}
        offReasonKey={photos.isFull ? 'floor.receive.flag.off.photosFull' : undefined}
      />
      <FieldButton
        labelKey="floor.receive.flag.send"
        tone="primary"
        onPress={() => send(started)}
        offReasonKey={sendOffKey}
      />
      <FieldButton labelKey="floor.receive.flag.keep" onPress={giveUp} />
    </>
  );
}

/** The flag the worker started: its package, its reason and its photos, until it is sent or given up. */
function StartedFlagCard({ control, started }: { control: FlagControl; started: StartedFlag }) {
  const { notice } = control.startedFlag.photos;
  return (
    <>
      {notice !== undefined && <NoticeCard notice={notice} />}
      <FieldCard tone="accent">
        <MessageText
          messageKey="floor.receive.flag.about"
          values={{ code: started.packageToFlag.packageCode }}
        />
        <DataText text={started.reason.label} />
        {control.sending ? (
          <MessageText messageKey="floor.receive.flag.sending" variant="support" />
        ) : (
          <StartedFlagActions control={control} started={started} />
        )}
      </FieldCard>
    </>
  );
}

/** What stands above the Flag issue button: the last flag's answer, the started flag, and the reasons of the pack once it is pressed. */
export function FlagCards({ control, readAgain }: { control: FlagControl; readAgain: () => void }) {
  const { askedFor, reasons, reasonsFailed, choose, closeReasons, startedFlag } = control;
  return (
    <>
      <FlagAnswer control={control} />
      {reasonsFailed && <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />}
      {startedFlag.flag !== undefined && (
        <StartedFlagCard control={control} started={startedFlag.flag} />
      )}
      {askedFor !== undefined && (
        <FieldCard tone="accent">
          <MessageText
            messageKey="floor.receive.flag.why"
            values={{ code: askedFor.packageCode }}
          />
          {reasons.map((reason) => (
            <PickRow
              key={reason.code}
              text={reason.label}
              onPress={() => choose(askedFor, reason)}
            />
          ))}
          <FieldButton labelKey="floor.receive.flag.keep" onPress={closeReasons} />
        </FieldCard>
      )}
    </>
  );
}
