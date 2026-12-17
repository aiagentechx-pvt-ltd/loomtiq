import { Button, Flex, Grid, Radio, Tag, notification, theme } from 'antd';
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import type { MessageKey } from '../../../i18n/en';
import { useMessages } from '../../../provider/use-ui';
import { shellMetrics } from '../../../theme/shell-metrics';
import { PageFrame } from '../../page-frame';
import type { LayoutConfig } from '../config';
import { useLayoutDraft } from '../layout-provider';
import { navLayouts } from '../nav-layouts';
import { preloadNavParts } from '../parts';
import { colourNameKeys, LayoutControls, type LayoutControlsProps } from './layout-controls';
import { LayoutPreview } from './layout-preview';
import type { PreviewScreen } from './sample';

/** The controls column at wide widths; the preview takes the rest. */
const controlsWidth = 360;
/** Long enough to reach Undo with the keyboard. */
const toastSeconds = 10;
const toastKey = 'layout-screen';
/** What the screen edits: not the view fields the shell changes as it is used. */
const editable = ({
  collapsed: _collapsed,
  navPinned: _navPinned,
  siderWidth: _width,
  aside,
  ...rest
}: LayoutConfig) => JSON.stringify([rest, aside.mode]);
const previewScreens: readonly PreviewScreen[] = ['home', 'list', 'form'];

/** Edits a draft of the shell's layout against a live preview, then saves, resets or undoes. */
export function LayoutScreen({ densities }: LayoutControlsProps): ReactElement {
  const t = useMessages();
  const { token } = theme.useToken();
  const wide = Grid.useBreakpoint().lg === true;
  const { draft, dirty, save, reset, undo } = useLayoutDraft();
  const [previewScreen, setPreviewScreen] = useState<PreviewScreen>('home');
  // Every layout can be picked here, so load the parts the saved one may not use.
  useEffect(() => {
    void preloadNavParts();
  }, []);
  const previewName = useId();
  const toastHost = useRef<HTMLSpanElement>(null);
  const resetButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  // The toast renders into a span that follows the page actions, so Undo is the next tab stop.
  const [toasts, holder] = notification.useNotification({
    getContainer: () => toastHost.current ?? document.body,
    placement: 'bottom',
  });

  // The layout the toast was shown for; an Undo on a later draft would drop the newer edits.
  const shownFor = useRef<string | null>(null);
  const justShown = useRef(false);
  useEffect(() => {
    const current = editable(draft);
    if (justShown.current) {
      justShown.current = false;
      shownFor.current = current;
    } else if (shownFor.current !== null && shownFor.current !== current) {
      shownFor.current = null;
      toasts.destroy(toastKey);
    }
  });

  const announce = (text: MessageKey) => {
    justShown.current = true;
    toasts.open({
      key: toastKey,
      role: 'status',
      type: 'success',
      title: t(text),
      duration: toastSeconds,
      actions: (
        <Button
          type="link"
          size="small"
          onClick={() => {
            undo();
            toasts.destroy(toastKey);
            resetButton.current?.focus();
          }}
        >
          {t('shell.layout.undo')}
        </Button>
      ),
    });
  };

  const saveDraft = () => {
    if (dirty) {
      // Save disables as it succeeds; focus must not fall to the page.
      if (document.activeElement === saveButton.current) {
        resetButton.current?.focus();
      }
      save();
      announce('shell.layout.saved');
    }
  };
  const saveRef = useRef(saveDraft);
  useEffect(() => {
    saveRef.current = saveDraft;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const row = navLayouts.find((entry) => entry.id === draft.nav);
  const description = t('shell.layout.previewDescription', {
    layout: row ? t(row.nameKey) : '',
    top: t(colourNameKeys[draft.topColour]),
    rail: t(colourNameKeys[draft.railColour]),
    theme: t(`shell.layout.theme.${draft.theme}` as MessageKey),
    density: t(`shell.layout.density.${draft.density}` as MessageKey),
  });

  // One group, so the page heading keeps the marker, Reset and Save together at its end.
  const actions = (
    <Flex align="center" gap={token.sizeXS} style={{ flex: 'none' }}>
      <span role="status">
        {dirty ? <Tag color="warning">{t('shell.layout.notSaved')}</Tag> : null}
      </span>
      <Button
        ref={resetButton}
        onClick={() => {
          reset();
          announce('shell.layout.resetDone');
        }}
      >
        {t('shell.layout.reset')}
      </Button>
      <Button
        ref={saveButton}
        type="primary"
        disabled={!dirty}
        aria-keyshortcuts="Control+S Meta+S"
        onClick={saveDraft}
      >
        {t('shell.layout.save')}
        <kbd
          aria-hidden="true"
          style={{
            marginInlineStart: token.marginXS,
            // The header's search key hint, drawn the same.
            padding: `${token.lineWidth}px ${token.paddingXXS}px`,
            fontFamily: token.fontFamily,
            fontSize: shellMetrics.keyHintFontSize,
            border: `${token.lineWidth}px solid currentColor`,
            borderRadius: token.borderRadiusSM,
          }}
        >
          {t('shell.layout.saveHint')}
        </kbd>
      </Button>
      <span ref={toastHost} />
    </Flex>
  );

  return (
    <PageFrame crumbs={[]} titleKey="shell.layout.title" actions={actions}>
      {holder}
      <Flex vertical={!wide} gap={token.sizeLG} align={wide ? 'flex-start' : 'stretch'}>
        <div style={wide ? { flex: `0 0 ${controlsWidth}px`, width: controlsWidth } : undefined}>
          <LayoutControls densities={densities} />
        </div>
        <Flex vertical gap={token.size} style={{ flex: 1, minWidth: 0 }}>
          <Flex align="center" justify="space-between" wrap gap={token.sizeSM}>
            <h2 style={{ margin: 0, fontSize: token.fontSizeLG }}>{t('shell.layout.preview')}</h2>
            <Radio.Group
              aria-label={t('shell.layout.preview')}
              name={previewName}
              value={previewScreen}
              optionType="button"
              onChange={(event) => setPreviewScreen(event.target.value as PreviewScreen)}
              options={previewScreens.map((value) => ({
                value,
                label: t(`shell.layout.preview.${value}` as MessageKey),
              }))}
            />
          </Flex>
          <LayoutPreview
            config={draft}
            screen={previewScreen}
            description={description}
            fitHeight={wide}
          />
        </Flex>
      </Flex>
    </PageFrame>
  );
}
