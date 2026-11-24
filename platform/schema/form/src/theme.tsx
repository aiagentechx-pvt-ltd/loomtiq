import { ConfigProvider, theme } from 'antd'
import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** Passed to ConfigProvider so primary and error text clear WCAG AA on antd's default blue and red. */
export const LMTQ_ANTD_TOKEN = {
  colorPrimary: '#1d4ed8',
  colorError: '#9f1239',
} as const

/** antd keys its CSS variables by `cssVar.key`. Two themes that share a key overwrite each other, so dark has its own key. */
export function SchemaTheme({ mode, children }: { mode?: 'light' | 'dark'; children: ReactNode }) {
  const algorithm = mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm
  return (
    <ConfigProvider theme={{ algorithm, token: LMTQ_ANTD_TOKEN, cssVar: { key: mode === 'dark' ? 'lmtq-dark' : 'lmtq' } }}>
      <TokenBridge mode={mode}>{children}</TokenBridge>
    </ConfigProvider>
  )
}

function TokenBridge({ mode, children }: { mode?: 'light' | 'dark'; children: ReactNode }) {
  const { token } = theme.useToken()
  const ref = useRef<HTMLDivElement>(null)
  const readable = readableColors(mode)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const vars: Record<string, string> = {
      '--ant-color-text': token.colorText,
      '--ant-color-text-secondary': token.colorTextSecondary,
      '--ant-color-bg-layout': token.colorBgLayout,
      '--ant-color-bg-container': token.colorBgContainer,
      '--ant-color-border': token.colorBorder,
      '--ant-color-primary': mode === 'dark' ? '#93c5fd' : token.colorPrimary,
      '--ant-color-primary-hover': token.colorPrimaryHover,
      '--ant-color-text-light-solid': token.colorTextLightSolid,
      '--ant-color-error': readable.error,
      '--ant-color-warning': readable.warning,
      '--ant-color-success': readable.success,
      '--ant-color-fill-quaternary': token.colorFillQuaternary,
      '--ant-color-fill-tertiary': token.colorFillTertiary,
      '--ant-color-fill-secondary': token.colorFillSecondary,
      '--ant-color-fill-alter': token.colorFillAlter,
      '--ant-control-item-bg-active': token.controlItemBgActive,
      '--ant-border-radius': `${token.borderRadius}px`,
      '--ant-padding-xxs': `${token.paddingXXS}px`,
      '--ant-padding-xs': `${token.paddingXS}px`,
      '--ant-padding-sm': `${token.paddingSM}px`,
      '--ant-padding': `${token.padding}px`,
      '--ant-font-family': token.fontFamily,
      '--ant-font-family-code': token.fontFamilyCode,
      '--ant-font-size-sm': `${token.fontSizeSM}px`,
      '--ant-font-size': `${token.fontSize}px`,
      '--ant-blue-1': token.blue1,
      '--ant-blue-7': readable.blue,
      '--ant-green-1': token.green1,
      '--ant-green-7': readable.success,
      '--ant-red-1': token.red1,
      '--ant-red-7': readable.red,
      '--ant-gold-1': token.gold1,
      '--ant-gold-8': readable.warning,
      '--ant-purple-1': token.purple1,
      '--ant-purple-7': readable.purple,
      '--ant-cyan-1': token.cyan1,
      '--ant-cyan-7': readable.cyan,
      '--ant-magenta-1': token.magenta1,
      '--ant-magenta-7': readable.magenta,
    }
    for (const [key, value] of Object.entries(vars)) node.style.setProperty(key, value)
  })
  return (
    <div ref={ref} className="lmtq-antd" data-lmtq-density={token.controlHeight}>
      {children}
    </div>
  )
}

function readableColors(mode?: 'light' | 'dark') {
  if (mode === 'dark') {
    return {
      error: '#fecaca',
      warning: '#fde68a',
      success: '#bbf7d0',
      red: '#fecaca',
      cyan: '#99f6e4',
      purple: '#e9d5ff',
      blue: '#bfdbfe',
      magenta: '#fecdd3',
    }
  }
  return {
    error: '#9f1239',
    warning: '#92400e',
    success: '#166534',
    red: '#9f1239',
    cyan: '#115e59',
    purple: '#5b21b6',
    blue: '#1e3a8a',
    magenta: '#9d174d',
  }
}

/** Popup overlays go to document.body so a virtualized scrollport cannot clip them. */
export function popupBody(node: HTMLElement): HTMLElement {
  return node.ownerDocument.body
}
