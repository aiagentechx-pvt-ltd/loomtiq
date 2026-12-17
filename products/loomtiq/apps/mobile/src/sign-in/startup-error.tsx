import { FloorFrame, MessageText } from '@loomtiq/mobile-ui';

/** Shown instead of the app when it cannot start (a bad setting or a device failure), so the fix is obvious. */
export function StartupError({
  detailKey,
  values,
}: {
  detailKey: 'floor.startup.setting' | 'floor.startup.device';
  values: Record<string, string>;
}) {
  return (
    <FloorFrame titleKey="shell.header.brand" statusKey="shell.connection.online">
      <MessageText messageKey="floor.startup.title" variant="title" />
      <MessageText messageKey={detailKey} values={values} />
    </FloorFrame>
  );
}
