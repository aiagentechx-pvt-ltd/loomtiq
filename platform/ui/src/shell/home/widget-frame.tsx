import {
  Button,
  Card,
  Dropdown,
  Grid,
  Skeleton,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import {
  Component,
  Fragment,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { useMediaQuery } from '../../provider/ui-provider';
import { useMessages } from '../../provider/use-ui';
import { IconMore, IconUnplug, IconX } from '../glyphs';
import type { HomeWidget, WidgetSpan } from './model';
import {
  arrangeMenu,
  cardBodyStyles,
  homeTileClass,
  tileDragProps,
} from './widget-frame-kit';

/** Below 768 px every widget spans 12; from 768 px to 1199 px a span up to 6 becomes 6, wider becomes 12; from 1200 px the saved span. */
export function effectiveSpan(span: WidgetSpan, screens: { md?: boolean; xl?: boolean }): number {
  if (screens.xl) return span;
  if (screens.md) return span <= 6 ? 6 : 12;
  return 12;
}

/** `inset` gives the skeleton the padding a flush widget's body does not have. */
export function WidgetSkeleton({ inset = false }: { inset?: boolean }) {
  const { token } = theme.useToken();
  const skeleton = <Skeleton active title={false} paragraph={{ rows: 3 }} />;
  return inset ? (
    <div style={{ padding: `0 ${token.paddingMD}px ${token.paddingMD}px` }}>{skeleton}</div>
  ) : (
    skeleton
  );
}

interface BoundaryProps {
  onReset?: () => void;
  children: ReactNode;
}

interface BoundaryState {
  failed: boolean;
  attempt: number;
}

/** "Did not load": the amber icon, the title and Try again, with no sentence (a block under 200 px tall). */
export function WidgetFailed({
  failedText,
  retryText,
  onRetry,
}: {
  failedText: string;
  retryText: string;
  onRetry: () => void;
}) {
  const { token } = theme.useToken();
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: token.sizeSM,
        padding: `${token.padding}px 0`,
        textAlign: 'center',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: token.controlHeightLG,
          height: token.controlHeightLG,
          borderRadius: token.borderRadius,
          color: token.colorWarningText,
          background: token.colorWarningBg,
        }}
      >
        <IconUnplug />
      </span>
      <Typography.Text strong>{failedText}</Typography.Text>
      <Button onClick={onRetry}>{retryText}</Button>
    </div>
  );
}

/** Keeps one widget's failure inside its own card. Try again remounts the widget. */
class WidgetBoundary extends Component<
  BoundaryProps & { failedText: string; retryText: string },
  BoundaryState
> {
  override state: BoundaryState = { failed: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  private retry = () => {
    this.props.onReset?.();
    this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }));
  };

  override render() {
    if (this.state.failed) {
      return (
        <WidgetFailed
          failedText={this.props.failedText}
          retryText={this.props.retryText}
          onRetry={this.retry}
        />
      );
    }
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}

/** The remove control: a quiet 28 px icon button in the title row. */
const removeSize = 28;
/** The same controls on a touch screen (`.ux-profile.md`: 44 px targets). */
const touchSize = 44;

export interface WidgetFrameProps {
  widget: HomeWidget;
  span: WidgetSpan;
  customising: boolean;
  /** Called by the boundary before Try again remounts the widget. */
  onReset?: () => void;
  /** Draws the title and a skeleton body, not the component. */
  loading?: boolean;
  onRemove?: () => void;
  removeRef?: Ref<HTMLButtonElement>;
  /** In Customise: the Arrange menu (size, move earlier, move later). */
  arrange?: WidgetArrange;
  /** In Customise: dragging the card onto another moves it there. */
  drag?: WidgetDrag;
}

export interface WidgetArrange {
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  onMove: (direction: 'earlier' | 'later') => void;
  onSize: (span: WidgetSpan) => void;
}

export interface WidgetDrag {
  /** This card is the one being dragged. */
  dragging: boolean;
  /** Another card is being dragged over this one. */
  over: boolean;
  onStart: () => void;
  onEnter: () => void;
  onDrop: () => void;
  onEnd: () => void;
}

function WidgetBody({
  loading,
  flush,
  customising,
  onReset,
  failedText,
  retryText,
  Body,
}: {
  loading?: boolean;
  flush?: boolean;
  customising: boolean;
  onReset?: () => void;
  failedText: string;
  retryText: string;
  Body: HomeWidget['component'];
}) {
  const skeleton = <WidgetSkeleton inset={flush === true} />;
  if (loading) {
    return (
      <div inert={customising} className={customising ? 'lq-home-tile-body--dimmed' : undefined}>
        {skeleton}
      </div>
    );
  }
  return (
    <div inert={customising} className={customising ? 'lq-home-tile-body--dimmed' : undefined}>
      <WidgetBoundary onReset={onReset} failedText={failedText} retryText={retryText}>
        <Suspense fallback={skeleton}>
          <Body />
        </Suspense>
      </WidgetBoundary>
    </div>
  );
}

function ArrangeMenuButton({
  label,
  arrange,
  span,
  sizes,
  iconButtonStyle,
}: {
  label: string;
  arrange: WidgetArrange;
  span: WidgetSpan;
  sizes: boolean;
  iconButtonStyle: { width: number; height: number; minWidth: number; color: string };
}) {
  const t = useMessages();
  const [menuOpen, setMenuOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = arrangeMenu(arrange, {
    sizes,
    span,
    sizeLabel: t('shell.home.size'),
    earlierLabel: t('shell.home.moveEarlier'),
    laterLabel: t('shell.home.moveLater'),
    sizeOfLabel: (size) => t(`shell.home.size.${size}`),
    onClose: () => setMenuOpen(false),
    onRefocus: () => trigger.current?.focus(),
  });
  // Escape is pressed on a menuitem (autoFocus), not the trigger: catch it in capture so the
  // menu closes, focus returns to Arrange, and Customise around it does not see the key.
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [menuOpen]);
  return (
    <Dropdown trigger={['click']} menu={menu} autoFocus open={menuOpen} onOpenChange={setMenuOpen}>
      <Tooltip title={t('shell.home.arrange', { name: label })} open={menuOpen ? false : undefined}>
        <Button
          ref={trigger}
          type="text"
          className="lq-icon-button"
          aria-label={t('shell.home.arrange', { name: label })}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          icon={<IconMore />}
          style={iconButtonStyle}
        />
      </Tooltip>
    </Dropdown>
  );
}

function WidgetCustomiseExtra({
  label,
  arrange,
  span,
  sizes,
  onRemove,
  removeRef,
  iconButtonStyle,
  gap,
}: {
  label: string;
  arrange?: WidgetArrange;
  span: WidgetSpan;
  sizes: boolean;
  onRemove?: () => void;
  removeRef?: Ref<HTMLButtonElement>;
  iconButtonStyle: { width: number; height: number; minWidth: number; color: string };
  gap: number;
}) {
  const t = useMessages();
  return (
    <span style={{ display: 'inline-flex', gap }}>
      {arrange ? (
        <ArrangeMenuButton
          label={label}
          arrange={arrange}
          span={span}
          sizes={sizes}
          iconButtonStyle={iconButtonStyle}
        />
      ) : null}
      <Tooltip title={t('shell.home.remove', { name: label })}>
        <Button
          ref={removeRef}
          type="text"
          className="lq-icon-button"
          aria-label={t('shell.home.remove', { name: label })}
          icon={<IconX />}
          onClick={onRemove}
          style={iconButtonStyle}
        />
      </Tooltip>
    </span>
  );
}

function frameIconStyle(controlSize: number, color: string) {
  return { width: controlSize, height: controlSize, minWidth: controlSize, color };
}

function frameCardStyles(token: {
  paddingSM: number;
  paddingMD: number;
  borderRadiusLG: number;
}, flush: boolean | undefined) {
  return {
    header: {
      minHeight: removeSize + 2 * token.paddingSM,
      padding: `0 ${token.paddingSM}px 0 ${token.paddingMD}px`,
      borderBottom: 'none',
    },
    body: cardBodyStyles(flush, token.paddingMD, token.borderRadiusLG),
  };
}

export function WidgetFrame({
  widget,
  span,
  customising,
  onReset,
  loading,
  onRemove,
  removeRef,
  arrange,
  drag,
}: WidgetFrameProps) {
  const t = useMessages();
  const screens = Grid.useBreakpoint();
  const { token } = theme.useToken();
  const label = t(widget.labelKey);
  const Body = widget.component;
  // A finger needs the profile's 44 px target; a mouse keeps the quiet 28 px control.
  const controlSize = useMediaQuery('(pointer: coarse)') ? touchSize : removeSize;
  const iconButtonStyle = frameIconStyle(controlSize, token.colorTextSecondary);
  const extra = customising ? (
    <WidgetCustomiseExtra
      label={label}
      arrange={arrange}
      span={span}
      sizes={screens.xl === true}
      onRemove={onRemove}
      removeRef={removeRef}
      iconButtonStyle={iconButtonStyle}
      gap={token.sizeXXS}
    />
  ) : null;
  return (
    <section
      aria-label={label}
      className={homeTileClass(drag)}
      style={{ gridColumn: `span ${effectiveSpan(span, screens)}` }}
      {...tileDragProps(drag, widget.id)}
    >
      <Card
        size="small"
        title={label}
        // The frame's card: a 52 px title row inset 20 px, no rule under it, a body inset 20 px.
        styles={frameCardStyles(token, widget.flush)}
        extra={extra}
      >
        <WidgetBody
          loading={loading}
          flush={widget.flush}
          customising={customising}
          onReset={onReset}
          failedText={t('shell.home.widgetFailed')}
          retryText={t('shell.home.tryAgain')}
          Body={Body}
        />
      </Card>
    </section>
  );
}
