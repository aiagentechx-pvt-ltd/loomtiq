import { Avatar, Button, Flex, Segmented, Select, Skeleton, theme, Tooltip } from 'antd';
import { useState, type ReactNode } from 'react';
import { StatusChip } from '../components/controls';
import { ConfirmDialog } from '../components/dialogs';
import { UndoToast } from '../components/undo-toast';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { IconLock, IconLogOut, IconPassword, IconUnplug } from './glyphs';
import './shell.css';

/** What the page shows: `GET /auth/profile`, and the name to show without an employee record. */
export interface ProfileView {
  displayName: string;
  employee: {
    code: string;
    name: string;
    designation: string;
    workEmail: string | null;
    status: 'active' | 'inactive';
  } | null;
  roles: readonly { id: string; name: string }[];
  branches: readonly { id: string; code: string; name: string }[];
  defaultBranchId: string | null;
  /** Instants. */
  passwordChangedAt: string | null;
  lastSignInAt: string | null;
  otherSessions: number;
}

export type ProfileTheme = 'light' | 'dark' | 'system';

export interface MyProfileProps {
  state: { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; profile: ProfileView };
  onRetry: () => void;
  theme: ProfileTheme;
  onTheme: (theme: ProfileTheme) => void;
  /** The layout density. Spacious and floor show neither table row choice. */
  density: 'compact' | 'comfortable' | 'spacious' | 'floor';
  onDensity: (density: 'compact' | 'comfortable') => void;
  /** A screen key, or null for My Home. */
  startOn: string | null;
  /** The screens the user holds, to start on. My Home comes first on its own. */
  startOptions: readonly { key: string; label: string }[];
  onStartOn: (screenKey: string | null) => void;
  /** Saves the default branch; a refusal says why, for the field. */
  onDefaultBranch: (
    branchId: string | null,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onChangePassword: () => void;
  onSignOutEverywhere: () => Promise<{ ok: true; ended: number } | { ok: false }>;
}

const homeValue = '__home__';
// Segmented picks its first option when the value is undefined; a value that
// matches no option keeps both table row choices unchosen for a spacious or floor layout.
const noTableRowChoice = '';

function initials(name: string): string {
  const [first = '', second] = name.split(/[^\p{L}\p{N}]+/u).filter((part) => part !== '');
  return (second ? first.charAt(0) + second.charAt(0) : first.slice(0, 2)).toUpperCase();
}

function Card({ title, label, children }: { title?: string; label: string; children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <section
      aria-label={label}
      style={{
        background: token.colorBgContainer,
        border: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadiusLG,
      }}
    >
      {title ? (
        <h2
          style={{
            display: 'flex',
            alignItems: 'center',
            height: 48,
            margin: 0,
            padding: `0 ${token.paddingLG - 4}px`,
            fontSize: token.fontSize + 1,
            fontWeight: token.fontWeightStrong,
            color: token.colorTextHeading,
          }}
        >
          {title}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

/** A preference or sign-in row: the label, then the value or control at the end. */
function Row({
  label,
  children,
  labelId,
}: {
  label: string;
  children: ReactNode;
  labelId?: string;
}) {
  const { token } = theme.useToken();
  return (
    <Flex
      align="center"
      wrap
      gap={token.size}
      style={{
        minHeight: 56,
        padding: `${token.paddingXS}px ${token.paddingLG - 4}px`,
        borderTop: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
      }}
    >
      <span id={labelId} style={{ flex: 1, minWidth: 120, color: token.colorText }}>
        {label}
      </span>
      <Flex align="center" gap={token.sizeSM} wrap>
        {children}
      </Flex>
    </Flex>
  );
}

function Loading() {
  const { token } = theme.useToken();
  // Hidden from a screen reader: the skeleton draws its title bar as a heading without text.
  const block = (rows: number) => (
    <div
      aria-hidden="true"
      style={{
        padding: token.paddingLG - 4,
        background: token.colorBgContainer,
        border: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadiusLG,
      }}
    >
      <Skeleton active title paragraph={{ rows }} />
    </div>
  );
  return (
    <div aria-busy="true" className="lq-profile-grid">
      <Flex vertical gap={token.size} className="lq-profile-side">
        {block(5)}
        {block(3)}
      </Flex>
      <Flex vertical gap={token.size} className="lq-profile-main">
        {block(4)}
        {block(3)}
      </Flex>
    </div>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Flex
      role="alert"
      vertical
      align="center"
      justify="center"
      gap={token.sizeXS}
      style={{ minHeight: 360 }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 56,
          height: 56,
          borderRadius: token.borderRadiusLG,
          color: token.colorWarningText,
          background: token.colorWarningBg,
        }}
      >
        <IconUnplug />
      </span>
      <strong style={{ fontSize: token.fontSizeHeading4, color: token.colorTextHeading }}>
        {t('profile.didNotLoad')}
      </strong>
      <Button onClick={onRetry} style={{ marginTop: token.marginXS }}>
        {t('shell.home.tryAgain')}
      </Button>
    </Flex>
  );
}

/**
 * "My profile": who the user is, their access, their own preferences, and their sign-in. The page
 * title ("My profile") comes from the host's page frame, so it stays while the page loads or fails.
 */
export function MyProfile(props: MyProfileProps) {
  if (props.state.kind === 'loading') {
    return <Loading />;
  }
  if (props.state.kind === 'failed') {
    return <Failed onRetry={props.onRetry} />;
  }
  return <Ready {...props} profile={props.state.profile} />;
}

function Ready({
  profile,
  theme: themeChoice,
  onTheme,
  density,
  onDensity,
  startOn,
  startOptions,
  onStartOn,
  onDefaultBranch,
  onChangePassword,
  onSignOutEverywhere,
}: MyProfileProps & { profile: ProfileView }) {
  const t = useMessages();
  const { token } = theme.useToken();
  const { formatDate, formatDateTime } = useBranchClock();
  const [defaultId, setDefaultId] = useState(profile.defaultBranchId);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ key: number; previous: string | null } | null>(null);
  const [others, setOthers] = useState(profile.otherSessions);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<{ key: number; text: string } | null>(null);
  const employee = profile.employee;
  const name = employee?.name ?? profile.displayName;
  const secondary = { color: token.colorTextSecondary };

  const saveDefault = async (next: string | null, undo = false) => {
    const previous = defaultId;
    setDefaultId(next);
    setBranchError(null);
    const answer = await onDefaultBranch(next);
    if (!answer.ok) {
      setDefaultId(previous);
      setBranchError(answer.message);
      return;
    }
    setSaved(undo ? null : { key: (saved?.key ?? 0) + 1, previous });
  };

  const signOutEverywhere = async () => {
    setConfirming(false);
    const answer = await onSignOutEverywhere();
    const text = answer.ok
      ? t(answer.ended === 1 ? 'profile.signedOutOne' : 'profile.signedOutMany', {
          count: answer.ended,
        })
      : t('profile.signOutFailed');
    if (answer.ok) {
      setOthers(0);
    }
    setNotice({ key: (notice?.key ?? 0) + 1, text });
  };

  const detail = (label: string, value: string) => (
    <Flex
      key={label}
      align="baseline"
      gap={token.sizeSM}
      style={{ padding: `${token.paddingXS + 2}px 0` }}
    >
      <span style={{ flex: 'none', width: 96, fontSize: token.fontSizeSM + 1, ...secondary }}>
        {label}
      </span>
      <span
        style={{
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          color: token.colorText,
        }}
      >
        {value}
      </span>
    </Flex>
  );

  const chip = (text: ReactNode, key: string) => (
    <li
      key={key}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: token.sizeXXS,
        height: 26,
        padding: `0 ${token.paddingXS + 2}px`,
        fontSize: token.fontSizeSM + 1,
        borderRadius: token.borderRadius,
        background: token.colorFillTertiary,
        color: token.colorText,
      }}
    >
      {text}
    </li>
  );

  const devices = others + 1;
  return (
    <>
      <div className="lq-profile-grid">
        <Flex vertical gap={token.size} className="lq-profile-side">
          <Card label={name}>
            <Flex
              vertical
              align="center"
              gap={token.sizeSM}
              style={{
                padding: `${token.paddingLG}px ${token.paddingLG - 4}px ${token.paddingLG - 4}px`,
              }}
            >
              <Avatar
                size={72}
                style={{
                  background: 'var(--lq-chrome-marker)',
                  color: 'var(--lq-chrome-on-marker)',
                  fontSize: token.fontSizeHeading3,
                  fontWeight: token.fontWeightStrong,
                }}
              >
                {initials(name)}
              </Avatar>
              <strong style={{ fontSize: token.fontSizeHeading4, color: token.colorTextHeading }}>
                {name}
              </strong>
              {employee ? (
                <Flex align="center" gap={token.sizeXS}>
                  <span style={{ fontVariantNumeric: 'tabular-nums', ...secondary }}>
                    {employee.code}
                  </span>
                  <StatusChip tone={employee.status === 'active' ? 'success' : 'neutral'}>
                    {t(employee.status === 'active' ? 'profile.active' : 'profile.inactive')}
                  </StatusChip>
                </Flex>
              ) : null}
            </Flex>
            {employee ? (
              <div style={{ padding: `0 ${token.paddingLG - 4}px ${token.paddingXS}px` }}>
                {detail(t('profile.designation'), employee.designation)}
                {employee.workEmail ? detail(t('profile.email'), employee.workEmail) : null}
              </div>
            ) : null}
            <Flex
              align="center"
              gap={token.sizeXXS}
              style={{
                padding: `${token.paddingSM}px ${token.paddingLG - 4}px`,
                borderTop: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
                fontSize: token.fontSizeSM + 1,
                ...secondary,
              }}
            >
              <Tooltip title={t('profile.setByAdminTip')}>
                <span style={{ display: 'inline-flex', opacity: 0.7 }}>
                  <IconLock />
                </span>
              </Tooltip>
              {t('profile.setByAdmin')}
            </Flex>
          </Card>
          <Card title={t('profile.access')} label={t('profile.access')}>
            {[
              {
                label: t('profile.roles'),
                items: profile.roles.map((role) => chip(role.name, role.id)),
              },
              {
                label: t('profile.branches'),
                items: profile.branches.map((branch) =>
                  chip(
                    <>
                      {branch.id === defaultId ? (
                        <span aria-hidden="true" style={{ color: token.colorWarning }}>
                          ★
                        </span>
                      ) : null}
                      {branch.name}
                      {branch.id === defaultId ? (
                        <span className="lq-frame-sr">{t('profile.defaultMark')}</span>
                      ) : null}
                    </>,
                    branch.id,
                  ),
                ),
              },
            ].map((group) => (
              <div
                key={group.label}
                style={{
                  padding: `${token.paddingSM + 2}px ${token.paddingLG - 4}px ${token.padding}px`,
                  borderTop: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
                }}
              >
                <div
                  style={{
                    marginBottom: token.marginXS,
                    fontSize: token.fontSizeSM + 1,
                    ...secondary,
                  }}
                >
                  {group.label}
                </div>
                <ul
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    margin: 0,
                    padding: 0,
                    listStyle: 'none',
                  }}
                >
                  {group.items}
                </ul>
              </div>
            ))}
          </Card>
        </Flex>
        <Flex vertical gap={token.size} className="lq-profile-main">
          <Card title={t('profile.preferences')} label={t('profile.preferences')}>
            <Row label={t('profile.theme')} labelId="lq-profile-theme">
              <Segmented
                aria-labelledby="lq-profile-theme"
                role="radiogroup"
                value={themeChoice}
                onChange={(value) => onTheme(value as ProfileTheme)}
                options={[
                  { value: 'light', label: t('profile.theme.light') },
                  { value: 'dark', label: t('profile.theme.dark') },
                  { value: 'system', label: t('profile.theme.system') },
                ]}
              />
            </Row>
            <Row label={t('profile.defaultBranch')} labelId="lq-profile-branch">
              <Flex vertical gap={token.sizeXXS}>
                <Select
                  aria-labelledby="lq-profile-branch"
                  status={branchError ? 'error' : undefined}
                  value={defaultId ?? undefined}
                  allowClear
                  onChange={(value: string | undefined) => void saveDefault(value ?? null)}
                  options={profile.branches.map((branch) => ({
                    value: branch.id,
                    title: branch.name,
                    label: (
                      <Flex justify="space-between" gap={token.sizeXS}>
                        <span>{branch.name}</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums', ...secondary }}>
                          {branch.code}
                        </span>
                      </Flex>
                    ),
                  }))}
                  style={{ width: 240 }}
                />
                {branchError ? (
                  <span
                    role="alert"
                    style={{ color: token.colorErrorText, fontSize: token.fontSizeSM }}
                  >
                    {branchError}
                  </span>
                ) : null}
              </Flex>
            </Row>
            <Row label={t('profile.startOn')} labelId="lq-profile-start">
              <Select
                aria-labelledby="lq-profile-start"
                value={startOn ?? homeValue}
                onChange={(value: string) => onStartOn(value === homeValue ? null : value)}
                options={[
                  { value: homeValue, title: t('nav.home'), label: t('nav.home') },
                  ...startOptions.map((option) => ({
                    value: option.key,
                    title: option.label,
                    label: option.label,
                  })),
                ]}
                style={{ width: 240 }}
              />
            </Row>
            <Row label={t('profile.tableRows')} labelId="lq-profile-rows">
              <Segmented
                aria-labelledby="lq-profile-rows"
                role="radiogroup"
                value={density === 'spacious' || density === 'floor' ? noTableRowChoice : density}
                onChange={(value) => onDensity(value as 'compact' | 'comfortable')}
                options={[
                  { value: 'comfortable', label: t('profile.comfortable') },
                  { value: 'compact', label: t('profile.compact') },
                ]}
              />
            </Row>
          </Card>
          <Card title={t('profile.signIn')} label={t('profile.signIn')}>
            <Row label={t('profile.password')}>
              <span style={secondary}>
                {profile.passwordChangedAt
                  ? t('profile.passwordChanged', { date: formatDate(profile.passwordChangedAt) })
                  : t('profile.passwordNotChanged')}
              </span>
              <Button icon={<IconPassword />} onClick={onChangePassword}>
                {t('shell.user.changePassword')}
              </Button>
            </Row>
            <Row label={t('profile.lastSignIn')}>
              <span style={{ fontVariantNumeric: 'tabular-nums', ...secondary }}>
                {profile.lastSignInAt
                  ? formatDateTime(profile.lastSignInAt)
                  : t('profile.firstSignIn')}
              </span>
            </Row>
            <Row label={t('profile.devices')}>
              <span style={secondary}>
                {t(devices === 1 ? 'profile.oneDevice' : 'profile.deviceCount', { count: devices })}
              </span>
              {others > 0 ? (
                <Button danger icon={<IconLogOut />} onClick={() => setConfirming(true)}>
                  {t('profile.signOutAll')}
                </Button>
              ) : null}
            </Row>
          </Card>
        </Flex>
      </div>
      <ConfirmDialog
        open={confirming}
        danger
        titleKey="profile.signOutAll.title"
        body={t(others === 1 ? 'profile.signOutAll.bodyOne' : 'profile.signOutAll.bodyMany', {
          count: others,
        })}
        confirmKey="profile.signOutAll"
        cancelKey="profile.signOutAll.stay"
        onConfirm={() => void signOutEverywhere()}
        onCancel={() => setConfirming(false)}
      />
      {saved ? (
        <UndoToast
          key={saved.key}
          text={t('profile.branchSaved')}
          actionLabel={t('shell.scope.undo')}
          onAction={() => {
            const previous = saved.previous;
            setSaved(null);
            void saveDefault(previous, true);
          }}
          onTimeout={() => setSaved(null)}
        />
      ) : null}
      {notice ? (
        <UndoToast key={`n${notice.key}`} text={notice.text} onTimeout={() => setNotice(null)} />
      ) : null}
    </>
  );
}
