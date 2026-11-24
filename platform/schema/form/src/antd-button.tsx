import { Button } from 'antd'
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'danger' | 'primary'
  children?: ReactNode
}

/** antd draws the button. `type` stays the HTML type; antd does not own form state. */
export const SchemaButton = forwardRef<HTMLButtonElement, Props>(function SchemaButton({ type, tone, className, children, color, ...rest }, ref) {
  void color
  const submit = type === 'submit'
  const filled = tone === 'primary' || tone === 'danger' || submit
  return (
    <Button
      ref={ref}
      htmlType={submit ? 'submit' : 'button'}
      type={filled ? 'primary' : 'default'}
      danger={tone === 'danger'}
      className={className}
      {...rest}
    >
      {children}
    </Button>
  )
})
