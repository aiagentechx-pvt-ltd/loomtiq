import { policyFieldApplications, policyRanges, type ApplicationId } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';

export interface PolicyField {
  name: string;
  labelKey: MessageKey;
  kind: 'number' | 'boolean';
  /** Inclusive whole-number range, shared with the policy API. */
  range?: { readonly min: number; readonly max: number };
  /** Shown after a number, as the "Security settings" design does. */
  unitKey?: MessageKey;
  /** Turns the value off and says why; the saved value stays as it is until something reads it. */
  turnedOffReasonKey?: MessageKey;
}

interface PolicyGroup {
  headingKey: MessageKey;
  fields: readonly PolicyField[];
}

/** Every value in `PolicyValues`, in the order of the "Security settings" design. */
const POLICY_GROUPS: readonly PolicyGroup[] = [
  {
    headingKey: 'access.policy.group.password',
    fields: [
      {
        name: 'password.minLength',
        labelKey: 'access.policy.field.password.minLength',
        kind: 'number',
        range: policyRanges['password.minLength'],
        unitKey: 'access.policy.unit.characters',
      },
      { name: 'password.upper', labelKey: 'access.policy.field.password.upper', kind: 'boolean' },
      { name: 'password.lower', labelKey: 'access.policy.field.password.lower', kind: 'boolean' },
      { name: 'password.digit', labelKey: 'access.policy.field.password.digit', kind: 'boolean' },
      {
        name: 'password.special',
        labelKey: 'access.policy.field.password.special',
        kind: 'boolean',
      },
      {
        name: 'password.historyCount',
        labelKey: 'access.policy.field.password.historyCount',
        kind: 'number',
        range: policyRanges['password.historyCount'],
        unitKey: 'access.policy.unit.passwords',
      },
      {
        name: 'password.temporaryHours',
        labelKey: 'access.policy.field.password.temporaryHours',
        kind: 'number',
        range: policyRanges['password.temporaryHours'],
        unitKey: 'access.policy.unit.hours',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.session',
    fields: [
      {
        name: 'idleMinutes',
        labelKey: 'access.policy.field.idleMinutes',
        kind: 'number',
        range: policyRanges.idleMinutes,
        unitKey: 'access.policy.unit.minutes',
      },
      {
        name: 'absoluteHours',
        labelKey: 'access.policy.field.absoluteHours',
        kind: 'number',
        range: policyRanges.absoluteHours,
        unitKey: 'access.policy.unit.hours',
      },
      {
        name: 'warnSeconds',
        labelKey: 'access.policy.field.warnSeconds',
        kind: 'number',
        range: policyRanges.warnSeconds,
        unitKey: 'access.policy.unit.seconds',
      },
      {
        name: 'singleSessionPerChannel',
        labelKey: 'access.policy.field.singleSessionPerChannel',
        kind: 'boolean',
      },
      {
        name: 'keepSignedInAllowed',
        labelKey: 'access.policy.field.keepSignedInAllowed',
        kind: 'boolean',
      },
      {
        name: 'rememberEmployeeAllowed',
        labelKey: 'access.policy.field.rememberEmployeeAllowed',
        kind: 'boolean',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.throttle',
    fields: [
      {
        name: 'throttle.attempts',
        labelKey: 'access.policy.field.throttle.attempts',
        kind: 'number',
        range: policyRanges['throttle.attempts'],
        unitKey: 'access.policy.unit.wrongPasswords',
      },
      {
        name: 'throttle.windowMinutes',
        labelKey: 'access.policy.field.throttle.windowMinutes',
        kind: 'number',
        range: policyRanges['throttle.windowMinutes'],
        unitKey: 'access.policy.unit.minutes',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.mfa',
    fields: [
      {
        name: 'mfa.requiredForPrivileged',
        labelKey: 'access.policy.field.mfa.requiredForPrivileged',
        kind: 'boolean',
        turnedOffReasonKey: 'access.policy.turnedOff.mfa.requiredForPrivileged',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.floor',
    fields: [
      {
        name: 'pin.length',
        labelKey: 'access.policy.field.pin.length',
        kind: 'number',
        range: policyRanges['pin.length'],
        unitKey: 'access.policy.unit.digits',
      },
      {
        name: 'floor.recentShown',
        labelKey: 'access.policy.field.floor.recentShown',
        kind: 'boolean',
      },
      {
        name: 'floor.recentCount',
        labelKey: 'access.policy.field.floor.recentCount',
        kind: 'number',
        range: policyRanges['floor.recentCount'],
        unitKey: 'access.policy.unit.people',
      },
      {
        name: 'floor.codePinAllowed',
        labelKey: 'access.policy.field.floor.codePinAllowed',
        kind: 'boolean',
      },
      {
        name: 'floor.signInsPerAddress',
        labelKey: 'access.policy.field.floor.signInsPerAddress',
        kind: 'number',
        range: policyRanges['floor.signInsPerAddress'],
        unitKey: 'access.policy.unit.everyTenSeconds',
      },
      {
        name: 'badge.lifetimeDays',
        labelKey: 'access.policy.field.badge.lifetimeDays',
        kind: 'number',
        range: policyRanges['badge.lifetimeDays'],
        unitKey: 'access.policy.unit.days',
      },
    ],
  },
];

const readingApplications: Readonly<Record<string, readonly ApplicationId[]>> =
  policyFieldApplications;

/** The groups, each with only the values that something reads at this level. `null` is the customer. */
export function groupsAt(application: ApplicationId | null): readonly PolicyGroup[] {
  return POLICY_GROUPS.map((group) => ({
    ...group,
    fields: group.fields.filter(
      (field) => application === null || readingApplications[field.name]?.includes(application),
    ),
  })).filter((group) => group.fields.length > 0);
}
