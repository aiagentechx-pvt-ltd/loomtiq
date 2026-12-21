import type { GlyphName } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

/** How a group is drawn in its card header: a glyph and one line saying what the group does. */
interface GroupLook {
  glyph: GlyphName;
  noteKey: MessageKey;
}

/** By the group's heading key, so `POLICY_GROUPS` stays the one list of what the policy holds. */
export const GROUP_LOOK: Readonly<Record<string, GroupLook>> = {
  'access.policy.group.password': { glyph: 'key', noteKey: 'access.policy.group.password.note' },
  'access.policy.group.session': { glyph: 'history', noteKey: 'access.policy.group.session.note' },
  'access.policy.group.throttle': { glyph: 'lock', noteKey: 'access.policy.group.throttle.note' },
  'access.policy.group.mfa': { glyph: 'shield', noteKey: 'access.policy.group.mfa.note' },
  'access.policy.group.floor': { glyph: 'monitor', noteKey: 'access.policy.group.floor.note' },
};

/** The line under a value's label, where the design has one. */
export const FIELD_HELP: Readonly<Record<string, MessageKey>> = {
  'password.minLength': 'access.policy.help.password.minLength',
  'password.upper': 'access.policy.help.password.upper',
  'password.lower': 'access.policy.help.password.lower',
  'password.digit': 'access.policy.help.password.digit',
  'password.special': 'access.policy.help.password.special',
  warnSeconds: 'access.policy.help.warnSeconds',
  singleSessionPerChannel: 'access.policy.help.singleSessionPerChannel',
  'throttle.attempts': 'access.policy.help.throttle.attempts',
};

export interface AlwaysOnItem {
  labelKey: MessageKey;
  noteKey?: MessageKey;
}

/** Rules the product always applies, shown at the end of their group as text, not as a setting. */
export const ALWAYS_ON: Readonly<Record<string, readonly AlwaysOnItem[]>> = {
  'access.policy.group.password': [
    { labelKey: 'access.policy.alwaysOn.reuseCurrent' },
    {
      labelKey: 'access.policy.alwaysOn.temporaryFirst',
      noteKey: 'access.policy.alwaysOn.temporaryFirst.note',
    },
  ],
  'access.policy.group.throttle': [{ labelKey: 'access.policy.alwaysOn.auditAttempts' }],
};
