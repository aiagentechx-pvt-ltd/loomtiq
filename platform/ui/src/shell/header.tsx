import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  Flex,
  Input,
  Modal,
  Spin,
  theme,
  type InputRef,
  type ModalProps,
} from 'antd';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useSwitchGuard } from '../components/switch-guard';
import type { MessageKey } from '../i18n/en';
import type { MessageValues } from '../i18n/translate';
import { useMessages } from '../provider/use-ui';
import { shellMetrics } from '../theme/shell-metrics';
import type { ScreenMatch } from './layout/screen-search';
import {
  BrandMark,
  IconChevronDown,
  IconGrid,
  IconHelp,
  IconHelpdesk,
  IconPassword,
  IconLogOut,
  IconPlus,
  IconUser,
  IconRecord,
  IconScreen,
  IconSearch,
} from './glyphs';

export interface ProductOption {
  id: string;
  labelKey: MessageKey;
  current?: boolean;
}

/** The "All modules" button: a grid icon that opens the product list. */
export function ProductSwitcher({ products }: { products: ProductOption[] }) {
  const t = useMessages();
  const current = products.find((product) => product.current) ?? products[0];
  if (!current) {
    return null;
  }
  if (products.length < 2) {
    return <span>{t(current.labelKey)}</span>;
  }
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: products.map((product) => ({
          key: product.id,
          label: (
            <span>
              {t(product.labelKey)}
              {product.current ? <span> {t('shell.product.current')}</span> : null}
            </span>
          ),
        })),
      }}
    >
      <Button type="text" aria-label={t('shell.product.switch')} icon={<IconGrid />} />
    </Dropdown>
  );
}

export interface ScopeOption {
  id: string;
  label: string;
  /** The branch code, shown after the name. */
  code?: string;
  /** Known to the tab but refused when it was chosen: shown, and not offered. */
  unavailable?: boolean;
}

export interface ScopeSwitcherProps {
  organisation?: string;
  company?: string;
  branch: string;
  branches?: readonly ScopeOption[];
  activeBranchId?: string | null;
  corporate?: boolean;
  timeZone?: string;
  wide?: boolean;
  dirty?: boolean;
  /** Saves the dirty form; resolves `true` once saved. Adds "Save and switch" to the guard. */
  onSaveDirty?: () => Promise<boolean>;
  onChange?: (branchId: string) => void;
  /** The tab is moving to another branch: the button spins and the page shows a skeleton. */
  switching?: boolean;
  /**
   * The last switch, for the "Now in" toast. A new `key` opens it; Undo asks to go back to `fromId`.
   * `notice` replaces the "Now in" text, as when the tab's branch was no longer available.
   */
  switched?: { key: number; branch: string; fromId: string | null; notice?: string } | null;
}

function optionLabel(options: readonly ScopeOption[] | undefined, branchId: string): string {
  return options?.find((option) => option.id === branchId)?.label ?? branchId;
}

/** Branch changes held back while a form is dirty, and the dialog that asks first. */
export function useScopeChange(
  { branch, branches, activeBranchId, dirty, onSaveDirty, onChange }: ScopeSwitcherProps,
  modalRender?: ModalProps['modalRender'],
) {
  const t = useMessages();
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = () => trigger.current?.focus();
  const { request, guard } = useSwitchGuard({
    dirty,
    onSave: onSaveDirty,
    modalRender,
    returnFocus,
  });
  const choose = (branchId: string) => {
    if (branchId === activeBranchId) {
      return;
    }
    request({
      from: branch || t('shell.scope.selectBranch'),
      to: optionLabel(branches, branchId),
      go: () => onChange?.(branchId),
    });
  };
  return { choose, guard, trigger, returnFocus };
}

const searchMatch = (option: ScopeOption, query: string) => {
  const needle = query.trim().toLocaleLowerCase();
  return (
    needle === '' ||
    option.label.toLocaleLowerCase().includes(needle) ||
    (option.code ?? '').toLocaleLowerCase().includes(needle)
  );
};

const IconCheck = () => (
  <svg
    aria-hidden="true"
    width={16}
    height={16}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flex: 'none' }}
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/** "Change branch": a search field, then each branch by name and code, the current one checked. */
function BranchMenuPanel({
  options,
  activeBranchId,
  onChoose,
  onClose,
}: {
  options: readonly ScopeOption[];
  activeBranchId?: string | null;
  onChoose: (branchId: string) => void;
  onClose: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const search = useRef<InputRef>(null);
  const list = useRef<HTMLDivElement>(null);
  const shown = options.filter((option) => searchMatch(option, query));
  useEffect(() => {
    search.current?.focus();
  }, []);
  const items = () =>
    [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])].filter(
      (item) => !item.disabled,
    );
  const move = (step: 1 | -1, from: Element | null) => {
    const all = items();
    if (all.length === 0) {
      return;
    }
    const at = all.findIndex((item) => item === from);
    all[focusIndexAfterMove(at, step, all.length)]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1, document.activeElement);
    }
  };
  return (
    <div
      role="menu"
      aria-label={t('shell.scope.menu')}
      onKeyDown={onKeyDown}
      style={{
        minWidth: 280,
        padding: token.paddingXS,
        background: token.colorBgElevated,
        borderRadius: token.borderRadiusLG,
        boxShadow: token.boxShadowSecondary,
      }}
    >
      <label htmlFor={searchId} className="lq-frame-sr">
        {t('shell.scope.search')}
      </label>
      <Input
        id={searchId}
        ref={search}
        value={query}
        placeholder={t('shell.scope.searchPlaceholder')}
        prefix={
          <span style={{ display: 'flex', color: token.colorTextSecondary }}>
            <IconSearch />
          </span>
        }
        onChange={(event) => setQuery(event.target.value)}
        style={{ marginBottom: token.marginXXS }}
      />
      <div ref={list}>
        {shown.length === 0 ? (
          <Flex
            align="center"
            justify="space-between"
            gap={token.sizeXS}
            style={{ padding: `${token.paddingXXS}px ${token.paddingXS}px` }}
          >
            <span role="status" style={{ color: token.colorTextSecondary }}>
              {t('shell.scope.noMatch')}
            </span>
            <Button
              type="link"
              size="small"
              onClick={() => {
                setQuery('');
                search.current?.focus();
              }}
            >
              {t('shell.scope.clear')}
            </Button>
          </Flex>
        ) : (
          shown.map((option) => {
            const current = option.id === activeBranchId;
            return (
              <Button
                key={option.id}
                type="text"
                block
                role="menuitemradio"
                aria-checked={current}
                disabled={option.unavailable}
                onClick={() => onChoose(option.id)}
                style={{ justifyContent: 'flex-start', gap: token.sizeXS, fontWeight: 400 }}
              >
                <span style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>{option.label}</span>
                <span style={{ color: token.colorTextSecondary }}>
                  {option.unavailable ? t('shell.scope.unavailable') : option.code}
                </span>
                <span style={{ display: 'flex', width: 16, color: token.colorPrimary }}>
                  {current ? <IconCheck /> : null}
                </span>
              </Button>
            );
          })
        )}
      </div>
    </div>
  );
}

/** The branch button: the company, then the branch in the secondary colour, and a chevron. */
export function ScopeMenu({
  organisation,
  company,
  branch,
  branches,
  activeBranchId,
  corporate,
  timeZone,
  wide,
  switching,
  choose,
  trigger,
}: ScopeSwitcherProps & {
  choose: (branchId: string) => void;
  trigger?: RefObject<HTMLButtonElement | null>;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const branchLabel = branch || t('shell.scope.selectBranch');
  const owner = wide && organisation && company ? `${organisation}, ${company}` : company;
  const name = company
    ? t('shell.scope.button', { company, branch: branchLabel })
    : t('shell.scope.buttonBranch', { branch: branchLabel });
  const options = branches ?? [];
  const zone = timeZone ? (
    <span className="lq-header-text lq-header-zone">
      {t('shell.scope.timesIn', { zone: timeZone })}
    </span>
  ) : null;
  const secondary = { color: token.colorTextSecondary };
  // The label gives way first on a narrow header, cut with an ellipsis, so the header keeps one row.
  const text = (
    <Flex component="span" align="center" gap={token.sizeXS} style={{ minWidth: 0 }}>
      {owner ? <span className="lq-header-text">{owner}</span> : null}
      <span className="lq-header-text" style={owner ? secondary : undefined}>
        {branchLabel}
      </span>
      {corporate ? <span style={secondary}>{t('shell.scope.corporate')}</span> : null}
    </Flex>
  );
  const row = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: token.sizeXS,
    minWidth: 0,
  } as const;
  if (options.length < 2) {
    return (
      <span className="lq-header-scope" aria-label={name} style={row}>
        {text}
        {zone}
      </span>
    );
  }
  const close = () => {
    setOpen(false);
    trigger?.current?.focus();
  };
  return (
    <span className="lq-header-scope" style={row}>
      <Dropdown
        trigger={['click']}
        open={open}
        onOpenChange={(next) => setOpen(next && !switching)}
        destroyOnHidden
        popupRender={() => (
          <BranchMenuPanel
            options={options}
            activeBranchId={activeBranchId}
            onClose={close}
            onChoose={(branchId) => {
              close();
              choose(branchId);
            }}
          />
        )}
      >
        <Button
          ref={trigger}
          type="text"
          aria-label={name}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-busy={switching || undefined}
          iconPlacement="end"
          icon={switching ? <Spin size="small" /> : <IconChevronDown />}
          // A hairline on the start edge divides the button from the logo.
          style={{
            marginInlineStart: token.sizeXXS,
            borderInlineStart: `${token.lineWidth}px solid ${token.colorSplit}`,
            borderRadius: 0,
            fontWeight: 400,
            minWidth: 0,
            maxWidth: '100%',
          }}
        >
          {text}
        </Button>
      </Dropdown>
      {zone}
    </span>
  );
}

export function ScopeSwitcher(props: ScopeSwitcherProps) {
  const { choose, guard, trigger } = useScopeChange(props);
  return (
    <>
      <ScopeMenu {...props} choose={choose} trigger={trigger} />
      {guard}
    </>
  );
}

/** Up to two initials: "Priya Nair" and "priya.nair@example.com" are both "PN". */
function initials(name: string): string {
  const [first = '', second] = name.split(/[^\p{L}\p{N}]+/u).filter((part) => part !== '');
  return (second ? first.charAt(0) + second.charAt(0) : first.slice(0, 2)).toUpperCase();
}

export function UserMenu({
  name,
  role,
  code,
  signOutForm,
  onSignOut,
  onShortcuts,
  onLayout,
  onProfile,
  onChangePassword,
}: {
  name: string;
  role: string;
  /** The employee code, shown under the name. Without it the role is shown. */
  code?: string;
  signOutForm?: string;
  onSignOut?: () => void;
  onShortcuts?: () => void;
  onLayout?: () => void;
  onProfile?: () => void;
  onChangePassword?: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const avatar = (size: number, fontSize: number) => (
    <Avatar
      size={size}
      style={{
        flex: 'none',
        background: 'var(--lq-chrome-marker)',
        color: 'var(--lq-chrome-on-marker)',
        fontSize,
        fontWeight: token.fontWeightStrong,
      }}
    >
      {initials(name)}
    </Avatar>
  );
  const below = code ?? role;
  const who = (
    <Flex align="center" gap={token.sizeSM} style={{ padding: `${token.paddingXXS}px 0` }}>
      {avatar(36, token.fontSizeSM)}
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span style={{ fontWeight: token.fontWeightStrong, color: token.colorText }}>{name}</span>
        {below ? (
          <span
            style={{
              fontSize: token.fontSizeSM,
              color: token.colorTextSecondary,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {below}
          </span>
        ) : null}
      </span>
    </Flex>
  );
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        style: { minWidth: 264 },
        items: [
          { key: 'who', label: who, disabled: true, style: { cursor: 'default' } },
          { type: 'divider' as const },
          ...(onProfile
            ? [
                {
                  key: 'profile',
                  icon: <IconUser />,
                  label: t('shell.user.profile'),
                  onClick: onProfile,
                },
              ]
            : []),
          ...(onChangePassword
            ? [
                {
                  key: 'password',
                  icon: <IconPassword />,
                  label: t('shell.user.changePassword'),
                  onClick: onChangePassword,
                },
              ]
            : []),
          ...(onLayout
            ? [{ key: 'layout', label: t('shell.user.layout'), onClick: onLayout }]
            : []),
          { key: 'shortcuts', label: t('shell.user.shortcuts'), onClick: onShortcuts },
          { type: 'divider' as const },
          signOutForm
            ? {
                key: 'out',
                danger: true,
                icon: <IconLogOut />,
                label: (
                  <button
                    type="submit"
                    className="lq-menu-submit"
                    form={signOutForm}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    {t('shell.user.signOut')}
                  </button>
                ),
              }
            : {
                key: 'out',
                danger: true,
                icon: <IconLogOut />,
                label: t('shell.user.signOut'),
                onClick: onSignOut,
              },
        ],
      }}
    >
      {/* The menu's first item names the user, so the button shows only their initials. */}
      <Button
        type="text"
        className="lq-header-user"
        aria-label={t('shell.user.menu')}
        icon={avatar(shellMetrics.avatar, shellMetrics.keyHintFontSize)}
      />
    </Dropdown>
  );
}

/** The logo (or the loomtiq ring mark) and the product name. */
export function Brand({ logoUrl }: { logoUrl?: string }) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Flex
      align="center"
      gap={token.sizeXS}
      style={{ flex: 'none', lineHeight: token.lineHeightLG }}
    >
      {logoUrl ? <img src={logoUrl} alt="" height={shellMetrics.brandMark} /> : <BrandMark />}
      <span
        className="lq-wordmark"
        style={{
          fontSize: token.fontSizeLG,
          fontWeight: token.fontWeightStrong,
          color: token.colorTextHeading,
        }}
      >
        {t('shell.header.brand')}
      </span>
    </Flex>
  );
}

export interface GlobalSearchApi {
  /** Focuses the field and opens its list, as Ctrl+K does. */
  open: () => void;
}

/** One document in the header search: its number, its party or subject, and a short note. */
export interface DocumentOption {
  key: string;
  number: string;
  title?: string;
  /** What it is and where it stands, such as "Ticket · Open · 24 Nov 2026". */
  detail?: string;
}

export interface DocumentSearchResult {
  rows: readonly DocumentOption[];
  /** More documents matched than were returned. */
  more: boolean;
  /** Some modules did not answer in time, so documents may be missing. */
  partial: boolean;
}

/** Documents in the header search. Without it the search finds screens only. */
export interface DocumentSearchProps {
  /** The documents for a query. `signal` aborts when a newer query replaces it. */
  search: (query: string, signal: AbortSignal) => Promise<DocumentSearchResult>;
  onOpen: (key: string) => void;
}

/** The fewest and most characters a document search sends. */
const documentQueryMin = 2;
const documentQueryMax = 100;
/** The search waits this long after the last key. */
const documentSearchDelayMs = 200;

type DocumentState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'done'; result: DocumentSearchResult };

/** Reads documents 200 ms after the last key, cancelling the request a newer query replaces. */
function useDocumentSearch(
  documents: DocumentSearchProps | undefined,
  query: string,
  open: boolean,
): DocumentState {
  const [state, setState] = useState<DocumentState>({ kind: 'idle' });
  const needle = query.trim();
  const search = documents?.search;
  useEffect(() => {
    if (!search || !open || needle.length < documentQueryMin || needle.length > documentQueryMax) {
      setState({ kind: 'idle' });
      return;
    }
    setState({ kind: 'loading' });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      search(needle, controller.signal).then(
        (result) => {
          if (!controller.signal.aborted) setState({ kind: 'done', result });
        },
        () => {
          if (!controller.signal.aborted) setState({ kind: 'failed' });
        },
      );
    }, documentSearchDelayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, open, needle]);
  return state;
}

type SearchOption =
  | { kind: 'screen'; key: string; match: ScreenMatch }
  | { kind: 'document'; key: string; document: DocumentOption };

/** Which results the command search shows. The chips appear only with document search. */
type SearchScope = 'all' | 'screens' | 'documents';
const searchScopes: readonly { scope: SearchScope; labelKey: MessageKey }[] = [
  { scope: 'all', labelKey: 'shell.search.scope.all' },
  { scope: 'screens', labelKey: 'shell.search.results' },
  { scope: 'documents', labelKey: 'shell.search.documents' },
];

/** Next focusable index in a menu: from none, step to the start or end; else wrap. */
function focusIndexAfterMove(at: number, step: 1 | -1, count: number): number {
  if (at === -1) {
    if (step === 1) {
      return 0;
    }
    return count - 1;
  }
  return (at + step + count) % count;
}

function documentSearchStatus(options: {
  documents?: DocumentSearchProps;
  scope: SearchScope;
  needle: string;
  found: DocumentState;
  documentRows: readonly DocumentOption[];
  t: (key: MessageKey, values?: MessageValues) => string;
}): string | null {
  const { documents, scope, needle, found, t } = options;
  if (!documents || scope === 'screens' || needle.length < documentQueryMin) {
    return null;
  }
  if (needle.length > documentQueryMax) {
    return t('shell.search.documents.tooLong', { max: documentQueryMax });
  }
  if (found.kind === 'loading' || found.kind === 'idle') {
    return t('shell.search.documents.searching');
  }
  if (found.kind === 'failed') {
    return t('shell.search.documents.failed');
  }
  const notes = [
    found.result.rows.length === 0 ? t('shell.search.documents.none') : null,
    found.result.more ? t('shell.search.documents.more') : null,
    found.result.partial ? t('shell.search.documents.partial') : null,
  ].filter((note) => note !== null);
  if (notes.length === 0) {
    return null;
  }
  return notes.join(' ');
}

function searchCountText(options: {
  screens: readonly ScreenMatch[];
  documentRows: readonly DocumentOption[];
  documents?: DocumentSearchProps;
  scope: SearchScope;
  wantScreens: boolean;
  found: DocumentState;
  documentStatus: string | null;
  t: (key: MessageKey, values?: MessageValues) => string;
}): string {
  const { screens, documentRows, documents, scope, wantScreens, found, documentStatus, t } =
    options;
  const screenCount =
    screens.length === 1
      ? t('shell.search.count.one')
      : t('shell.search.count.many', { count: screens.length });
  const searchesDocuments = Boolean(documents) && scope !== 'screens';
  // The document outcome is announced once it is known, not while it is read.
  if (!searchesDocuments || found.kind === 'loading' || found.kind === 'idle') {
    if (wantScreens) {
      return screenCount;
    }
    return '';
  }
  if (found.kind === 'failed') {
    return [wantScreens ? `${screenCount}.` : null, documentStatus].filter(Boolean).join(' ');
  }
  const documentCount =
    documentRows.length === 1
      ? t('shell.search.documents.count.one')
      : t('shell.search.documents.count.many', { count: documentRows.length });
  const counts = wantScreens ? `${screenCount}, ${documentCount}.` : `${documentCount}.`;
  return [counts, documentStatus].filter(Boolean).join(' ');
}

function ScreenResultBlock({
  screens,
  documents,
  heading,
  screenOptions,
}: {
  screens: readonly ScreenMatch[];
  documents?: DocumentSearchProps;
  heading: (key: MessageKey) => ReactNode;
  screenOptions: ReactNode;
}) {
  const t = useMessages();
  if (screens.length === 0) {
    return null;
  }
  if (documents) {
    return (
      <div role="group" aria-label={t('shell.search.results')}>
        {heading('shell.search.results')}
        {screenOptions}
      </div>
    );
  }
  return (
    <>
      {heading('shell.search.results')}
      {screenOptions}
    </>
  );
}

function noMatchKey(documents: DocumentSearchProps | undefined, scope: SearchScope): MessageKey {
  if (documents && scope !== 'screens') {
    return 'shell.search.noMatchAll';
  }
  return 'shell.search.noMatch';
}

function EmptySearchResults({
  documents,
  scope,
  needle,
  clear,
}: {
  documents?: DocumentSearchProps;
  scope: SearchScope;
  needle: string;
  clear: () => void;
}) {
  const t = useMessages();
  return (
    <div className="lq-command-empty">
      <span className="lq-command-empty-icon" aria-hidden="true">
        <IconSearch />
      </span>
      <strong role="status">{t(noMatchKey(documents, scope), { query: needle })}</strong>
      {needle ? (
        <Button size="small" onClick={clear}>
          {t('shell.search.clear')}
        </Button>
      ) : null}
    </div>
  );
}

function searchHeading(t: (key: MessageKey) => string, key: MessageKey) {
  return (
    <div aria-hidden="true" className="lq-command-heading">
      {t(key)}
    </div>
  );
}

function DocumentResultBlock({
  documentRows,
  documentOptions,
  heading,
}: {
  documentRows: readonly DocumentOption[];
  documentOptions: ReactNode;
  heading: ReactNode;
}) {
  const t = useMessages();
  if (documentRows.length === 0) {
    return null;
  }
  return (
    <div role="group" aria-label={t('shell.search.documents')}>
      {heading}
      {documentOptions}
    </div>
  );
}

function FilledSearchResults({
  documents,
  countText,
  listId,
  options,
  screens,
  screenOptions,
  documentRows,
  documentOptions,
  documentStatus,
}: {
  documents?: DocumentSearchProps;
  countText: string;
  listId: string;
  options: readonly SearchOption[];
  screens: readonly ScreenMatch[];
  screenOptions: ReactNode;
  documentRows: readonly DocumentOption[];
  documentOptions: ReactNode;
  documentStatus: string | null;
}) {
  const t = useMessages();
  const heading = (key: MessageKey) => searchHeading(t, key);
  return (
    <>
      <span role="status" className="lq-frame-sr">
        {countText}
      </span>
      {options.length > 0 ? (
        <div
          id={listId}
          role="listbox"
          aria-label={t(documents ? 'shell.search.resultsAll' : 'shell.search.results')}
        >
          <ScreenResultBlock
            screens={screens}
            documents={documents}
            heading={heading}
            screenOptions={screenOptions}
          />
          <DocumentResultBlock
            documentRows={documentRows}
            documentOptions={documentOptions}
            heading={heading('shell.search.documents')}
          />
        </div>
      ) : null}
      {documentStatus ? (
        <div aria-hidden="true" className="lq-command-note">
          {documentStatus}
        </div>
      ) : null}
    </>
  );
}

function GlobalSearchResults({
  nothing,
  documents,
  scope,
  needle,
  clear,
  countText,
  listId,
  options,
  screens,
  screenOptions,
  documentRows,
  documentOptions,
  documentStatus,
}: {
  nothing: boolean;
  documents?: DocumentSearchProps;
  scope: SearchScope;
  needle: string;
  clear: () => void;
  countText: string;
  listId: string;
  options: readonly SearchOption[];
  screens: readonly ScreenMatch[];
  screenOptions: ReactNode;
  documentRows: readonly DocumentOption[];
  documentOptions: ReactNode;
  documentStatus: string | null;
}) {
  if (nothing) {
    return (
      <EmptySearchResults documents={documents} scope={scope} needle={needle} clear={clear} />
    );
  }
  return (
    <FilledSearchResults
      documents={documents}
      countText={countText}
      listId={listId}
      options={options}
      screens={screens}
      screenOptions={screenOptions}
      documentRows={documentRows}
      documentOptions={documentOptions}
      documentStatus={documentStatus}
    />
  );
}

/** `text` with the first place it holds `needle` (ignoring case) in the match style. */
function Marked({ text, needle }: { text: string; needle: string }) {
  const at = needle ? text.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase()) : -1;
  if (at < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {text.slice(0, at)}
      <mark className="lq-command-mark">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

/** A key cap, as shown in the command search. */
function KeyCap({ children }: { children: ReactNode }) {
  return <kbd className="lq-command-key">{children}</kbd>;
}

/**
 * The header's search button: a search icon, "Search" and the `Ctrl K` key, on the chrome set's
 * field fill and border (the theme tokens where it is rendered). Without `onClick` it is a picture
 * of the button, for the layout preview.
 */
export function SearchTrigger({
  label,
  onClick,
  buttonProps,
}: {
  label?: string;
  onClick?: () => void;
  buttonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const edge = `${token.lineWidth}px solid ${token.colorBorder}`;
  const content = (
    <>
      <IconSearch />
      <span className="lq-search-trigger-text">{t('shell.search.trigger')}</span>
      <kbd
        className="lq-search-trigger-key"
        style={{ fontSize: shellMetrics.keyHintFontSize, border: edge }}
      >
        {t('shell.search.hint')}
      </kbd>
    </>
  );
  const style = { background: token.colorFillTertiary, border: edge };
  if (!onClick) {
    return (
      <span className="lq-search-trigger" style={style}>
        {content}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="lq-search-trigger"
      aria-label={label}
      onClick={onClick}
      style={style}
      {...buttonProps}
    >
      {content}
    </button>
  );
}

/**
 * The header search: `trigger`, a button for the header that opens the command search, and
 * `dialog`, a combobox over the screens the user holds and, with `documents`, the documents they
 * may open. Render `dialog` outside the header, so it keeps the page theme rather than the chrome.
 * The arrow keys move through the results, and Enter or a click opens the choice. Escape closes it
 * and puts focus back where it was before the search took it.
 */
export function useGlobalSearch({
  search,
  onOpen,
  documents,
  apiRef,
  modalRender,
}: {
  /** The matches for a query, in the order shown. */
  search: (query: string) => ScreenMatch[];
  onOpen: (screenKey: string) => void;
  documents?: DocumentSearchProps;
  apiRef: RefObject<GlobalSearchApi | null>;
  /** Wraps the dialog panel, so it keeps the kit's variables outside the chrome. */
  modalRender?: ModalProps['modalRender'];
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const listId = useId();
  const input = useRef<InputRef>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [active, setActive] = useState(0);
  const needle = query.trim();
  const wantScreens = scope !== 'documents';
  const screens = open && wantScreens ? search(query) : [];
  const found = useDocumentSearch(scope === 'screens' ? undefined : documents, query, open);
  const documentRows = found.kind === 'done' ? found.result.rows : [];
  const options: SearchOption[] = [
    ...screens.map((match) => ({ kind: 'screen' as const, key: `screen:${match.key}`, match })),
    ...documentRows.map((document) => ({
      kind: 'document' as const,
      key: `document:${document.key}`,
      document,
    })),
  ];
  const current = options[active] ? active : 0;
  const optionId = (index: number) => `${listId}-${index}`;
  const label = t(documents ? 'shell.search.placeholderAll' : 'shell.search.placeholder');
  const close = () => {
    setOpen(false);
    setQuery('');
    setScope('all');
    setActive(0);
  };
  // Where focus goes once the dialog has closed. It is set again after the closing animation,
  // because the dialog's focus trap holds focus until then.
  const focusAfter = useRef<HTMLElement | null>(null);
  const settleFocus = (target: HTMLElement | null) => {
    focusAfter.current = target;
    target?.focus();
  };
  const leave = () => {
    close();
    const target = returnTo.current?.isConnected ? returnTo.current : null;
    settleFocus(target ?? document.getElementById('main'));
  };
  const choose = (option: SearchOption) => {
    close();
    settleFocus(document.getElementById('main'));
    if (option.kind === 'screen') {
      onOpen(option.match.key);
    } else {
      documents?.onOpen(option.document.key);
    }
  };
  const show = () => {
    if (!open) {
      const before = document.activeElement;
      returnTo.current = before instanceof HTMLElement && before !== document.body ? before : null;
      setOpen(true);
    }
    input.current?.focus();
  };
  useImperativeHandle(apiRef, () => ({ open: show }));
  // The dialog's own focus handling runs first; the field takes focus after it.
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const clear = () => {
    setQuery('');
    setActive(0);
    input.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((current + step + options.length) % options.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const option = options[current];
      if (option) {
        choose(option);
      }
    }
  };
  const documentStatus = documentSearchStatus({
    documents,
    scope,
    needle,
    found,
    documentRows,
    t,
  });
  const countText = searchCountText({
    screens,
    documentRows,
    documents,
    scope,
    wantScreens,
    found,
    documentStatus,
    t,
  });
  const nothing =
    options.length === 0 &&
    (!documents ||
      scope === 'screens' ||
      found.kind === 'done' ||
      (wantScreens && needle.length < documentQueryMin));
  const row = (option: SearchOption, index: number, content: ReactNode) => (
    <div
      key={option.key}
      id={optionId(index)}
      role="option"
      aria-selected={index === current}
      className="lq-command-option"
      onMouseEnter={() => setActive(index)}
      onClick={() => choose(option)}
    >
      {content}
      {index === current ? (
        <span aria-hidden="true" className="lq-command-enter">
          <KeyCap>{t('shell.search.key.enter')}</KeyCap>
        </span>
      ) : null}
    </div>
  );
  const screenOptions = options.map((option, index) =>
    option.kind === 'screen'
      ? row(
          option,
          index,
          <>
            <span className="lq-command-well is-screen" aria-hidden="true">
              <IconScreen />
            </span>
            <span className="lq-command-text">
              <Marked text={t(option.match.labelKey)} needle={needle} />
            </span>
            <span className="lq-command-meta">{t(option.match.moduleLabelKey)}</span>
          </>,
        )
      : null,
  );
  const documentOptions = options.map((option, index) =>
    option.kind === 'document'
      ? row(
          option,
          index,
          <>
            <span className="lq-command-well is-document" aria-hidden="true">
              <IconRecord />
            </span>
            <span className="lq-command-text">
              <strong>
                <Marked text={option.document.number} needle={needle} />
              </strong>
              {option.document.title ? (
                <>
                  {' '}
                  <Marked text={option.document.title} needle={needle} />
                </>
              ) : null}
            </span>
            {option.document.detail ? (
              <span className="lq-command-meta">{option.document.detail}</span>
            ) : null}
          </>,
        )
      : null,
  );
  const results = (
    <GlobalSearchResults
      nothing={nothing}
      documents={documents}
      scope={scope}
      needle={needle}
      clear={clear}
      countText={countText}
      listId={listId}
      options={options}
      screens={screens}
      screenOptions={screenOptions}
      documentRows={documentRows}
      documentOptions={documentOptions}
      documentStatus={documentStatus}
    />
  );
  const trigger = (
    <SearchTrigger
      label={label}
      onClick={show}
      buttonProps={{
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-keyshortcuts': 'Control+K Meta+K',
      }}
    />
  );
  const dialog = (
    <Modal
      open={open}
      // Names the dialog for assistive technology; the field shows the same words.
      title={<span className="lq-frame-sr">{label}</span>}
      footer={null}
      closable={false}
      keyboard={false}
      destroyOnHidden
      // Instant open/close: a command palette should not wait on zoom, and jsdom never
      // finishes the leave animation so destroyOnHidden would leave the dialog mounted.
      transitionName=""
      maskTransitionName=""
      getContainer={() => document.body}
      focusable={{ focusTriggerAfterClose: false }}
      modalRender={modalRender}
      onCancel={leave}
      afterOpenChange={(opened) => {
        if (!opened && focusAfter.current?.isConnected) focusAfter.current.focus();
        if (!opened) focusAfter.current = null;
      }}
      width="min(640px, calc(100vw - 32px))"
      style={{ top: 'min(96px, 10vh)', paddingBottom: 0 }}
      styles={{
        container: { padding: 0, overflow: 'hidden' },
        header: { margin: 0, padding: 0 },
        body: { padding: 0 },
      }}
    >
      <div
        className="lq-command"
        onKeyDown={(event) => {
          // Handled here, so the shell's own Escape does not move focus after this one.
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            leave();
          }
        }}
      >
        <div className="lq-command-field">
          <span style={{ display: 'flex', color: token.colorTextSecondary }}>
            <IconSearch />
          </span>
          <Input
            ref={input}
            autoFocus
            variant="borderless"
            className="lq-command-input"
            role="combobox"
            aria-label={label}
            aria-expanded={options.length > 0}
            aria-controls={options.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={options.length > 0 ? optionId(current) : undefined}
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={label}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            style={{ flex: 1, minWidth: 0, padding: 0, fontSize: token.fontSizeLG }}
          />
          <span aria-hidden="true">
            <KeyCap>{t('shell.search.key.esc')}</KeyCap>
          </span>
        </div>
        {documents ? (
          <div role="group" aria-label={t('shell.search.scope')} className="lq-command-scopes">
            {searchScopes.map((item) => (
              <button
                key={item.scope}
                type="button"
                aria-pressed={scope === item.scope}
                className="lq-command-scope"
                onClick={() => {
                  setScope(item.scope);
                  setActive(0);
                  input.current?.focus();
                }}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
        ) : null}
        <div className="lq-command-results">{results}</div>
        <div aria-hidden="true" className="lq-command-keys">
          <span>
            <KeyCap>↑</KeyCap>
            <KeyCap>↓</KeyCap>
            {t('shell.search.key.move')}
          </span>
          <span>
            <KeyCap>{t('shell.search.key.enter')}</KeyCap>
            {t('shell.search.key.open')}
          </span>
          <span>
            <KeyCap>{t('shell.search.key.esc')}</KeyCap>
            {t('shell.search.key.close')}
          </span>
        </div>
      </div>
    </Modal>
  );
  return { trigger, dialog };
}

/** The header's right group: the financial-year chip, the create button, then `children`. */
export function HeaderActions({
  year,
  onCreate,
  children,
}: {
  year?: ReactNode;
  onCreate?: () => void;
  children: ReactNode;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Flex align="center" gap={token.sizeXXS} style={{ flex: 'none' }}>
      {year}
      {onCreate ? (
        <Button aria-label={t('shell.create')} icon={<IconPlus />} onClick={onCreate} />
      ) : null}
      {children}
    </Flex>
  );
}

export interface StatusBarProps {
  environment?: string;
  businessDate?: string;
  version?: string;
  onHelpdesk?: () => void;
  /** Drawn in place of the plain Helpdesk button, such as a `HelpdeskMenuButton` and its panel. */
  helpdesk?: ReactNode;
  onHelp?: () => void;
}

export interface HelpdeskMenuItem {
  key: string;
  label: string;
  /** A number shown after the label, such as open tickets. Left out while unknown. */
  count?: number;
  /** What the count means, for a screen reader: "3 open". */
  countLabel?: string;
}

/**
 * The footer's Helpdesk button as a menu. The arrow keys move through it, and Escape or a choice
 * closes it with focus back on the button. `buttonRef` lets the host return focus there after a
 * panel the menu opened closes.
 */
export function HelpdeskMenuButton({
  items,
  onChoose,
  onOpenChange,
  buttonRef,
}: {
  items: readonly HelpdeskMenuItem[];
  onChoose: (key: string) => void;
  onOpenChange?: (open: boolean) => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const own = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? own;
  return (
    <Dropdown
      trigger={['click']}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
      }}
      menu={{
        'aria-label': t('shell.status.helpdeskMenu'),
        items: items.map((item) => ({
          key: item.key,
          label: (
            <Flex align="center" justify="space-between" gap={token.sizeSM}>
              <span>{item.label}</span>
              {item.count === undefined ? null : (
                <>
                  <Badge
                    aria-hidden="true"
                    count={item.count}
                    showZero
                    color={token.colorFillSecondary}
                    style={{ color: token.colorText }}
                  />
                  {item.countLabel ? <span className="lq-frame-sr">{item.countLabel}</span> : null}
                </>
              )}
            </Flex>
          ),
        })),
        onClick: ({ key }) => {
          setOpen(false);
          onOpenChange?.(false);
          onChoose(key);
        },
      }}
    >
      <Button
        ref={button}
        type="text"
        size="small"
        aria-haspopup="menu"
        aria-expanded={open}
        icon={<IconHelpdesk />}
      >
        {t('shell.status.helpdesk')}
      </Button>
    </Dropdown>
  );
}

/** The footer status bar: environment, business date, then Helpdesk, Help and the version. */
export function StatusBarContent({
  environment,
  businessDate,
  version,
  onHelpdesk,
  helpdesk,
  onHelp,
}: StatusBarProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <>
      {environment ? (
        <Badge
          color={token.colorSuccessText}
          text={<span style={{ fontSize: token.fontSizeSM }}>{environment}</span>}
        />
      ) : null}
      {businessDate ? <span>{t('shell.status.businessDate', { date: businessDate })}</span> : null}
      <Flex align="center" gap={token.sizeXXS} style={{ marginInlineStart: 'auto' }}>
        {helpdesk ??
          (onHelpdesk ? (
            <Button type="text" size="small" icon={<IconHelpdesk />} onClick={onHelpdesk}>
              {t('shell.status.helpdesk')}
            </Button>
          ) : null)}
        {onHelp ? (
          <Button type="text" size="small" icon={<IconHelp />} onClick={onHelp}>
            {t('shell.status.help')}
          </Button>
        ) : null}
        {version ? (
          <span style={{ marginInlineStart: token.sizeXXS }}>
            {t('shell.status.version', { version })}
          </span>
        ) : null}
      </Flex>
    </>
  );
}
