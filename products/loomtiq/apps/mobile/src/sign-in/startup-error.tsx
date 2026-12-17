import { FloorFrame, MessageText } from '@loomtiq/mobile-ui';

/** Shown instead of the app when a setting is missing or invalid, so the fix is obvious. */
export function StartupError({ settingName }: { settingName: string }) {
  return (
    <FloorFrame titleKey="shell.header.brand" statusKey="shell.connection.online">
      <MessageText messageKey="floor.startup.title" variant="title" />
      <MessageText messageKey="floor.startup.setting" values={{ setting: settingName }} />
    </FloorFrame>
  );
}
