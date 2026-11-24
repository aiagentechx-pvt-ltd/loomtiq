import { Button } from 'antd'
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'danger' | 'neutral' | 'accent'
  children?: ReactNode
}

export const SchemaButton = forwardRef<HTMLButtonElement, Props>(function SchemaButton({ type, tone, className, children, color, ...rest }, ref) {
  void color
  const filled = tone === 'accent' || tone === 'danger' || type === 'submit'
  return (
    <Button
      ref={ref}
      htmlType={type === 'submit' ? 'submit' : 'button'}
      type={filled ? 'primary' : 'default'}
      danger={tone === 'danger'}
      className={className}
      {...rest}
    >
      {children}
    </Button>
  )
})
