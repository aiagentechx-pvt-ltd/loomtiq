import { ConfigProvider } from 'antd';
import type { ReactNode } from 'react';

export interface LockedFieldsProps {
  isLocked: boolean;
  children: ReactNode;
}

/**
 * Turns every control inside off while `isLocked`, such as a form whose send has no known result:
 * what was typed stays in view and cannot be changed. Put the send button outside.
 */
export function LockedFields({ isLocked, children }: LockedFieldsProps) {
  return (
    // Both are needed: the fieldset reaches native controls, antd's lists open without it noticing.
    <ConfigProvider componentDisabled={isLocked}>
      <fieldset className="lq-locked-fields" disabled={isLocked}>
        {children}
      </fieldset>
    </ConfigProvider>
  );
}
