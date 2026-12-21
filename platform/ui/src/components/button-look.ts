import type { CSSProperties } from 'react';
import type { ButtonProps } from './controls';

export function antButtonType(
  primary: boolean | undefined,
  kind: ButtonProps['kind'],
): 'primary' | 'text' | 'link' | 'default' {
  if (primary) {
    return 'primary';
  }
  if (kind === 'text' || kind === 'link') {
    return kind;
  }
  return 'default';
}

/** Inline style with the antd button variables the kit sets. */
export type ButtonLookStyle = CSSProperties & { [variable: `--${string}`]: string };

export interface ButtonLook {
  primary: boolean | undefined;
  danger: boolean | undefined;
  disabled: boolean | undefined;
  tonal: boolean;
  colors: {
    negative: string;
    primaryText: string;
    tonalHover: string;
    tonalPressed: string;
  };
}

/** The inline colours a kit button needs beyond antd's own: outlined danger and tonal. */
export function buttonLookStyle(look: ButtonLook): ButtonLookStyle | undefined {
  if (look.disabled || look.primary) {
    return undefined;
  }
  // An outlined danger button draws its text and border in the scheme's error text colour. antd
  // takes them from the danger fill, which dark keeps at the light value for white labels.
  if (look.danger) {
    return { color: look.colors.negative, borderColor: look.colors.negative };
  }
  if (!look.tonal) {
    return undefined;
  }
  // antd's filled button labels in colorPrimary and steps its fill to colorPrimaryBgHover and
  // colorPrimaryBorder, which here is the primary itself and would hide the label. The kit keeps
  // the label on colorPrimaryText and steps through two soft fills held at 4.5:1 (contrast spec).
  return {
    color: look.colors.primaryText,
    '--ant-btn-color-light-hover': look.colors.tonalHover,
    '--ant-btn-color-light-active': look.colors.tonalPressed,
  };
}
