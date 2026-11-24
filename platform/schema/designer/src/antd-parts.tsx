import { Button, Checkbox, Input, Select } from 'antd'
import { Children, forwardRef, isValidElement, useId, type ButtonHTMLAttributes, type ChangeEvent, type FocusEvent, type ReactNode } from 'react'
import { useClientControl } from './client-control.js'
import { popupBody } from './theme.js'

type SelectEvent = { target: { value: string } }

export const DButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function DButton(
  { type, className, children, color, ...rest },
  ref,
) {
  void color
  return (
    <Button
      ref={ref}
      htmlType={type === 'submit' ? 'submit' : 'button'}
      className={className}
      {...rest}
    >
      {children}
    </Button>
  )
})

export function DInput(props: {
  id?: string
  className?: string
  value?: string | number
  defaultValue?: string
  disabled?: boolean
  placeholder?: string
  'aria-label'?: string
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
}) {
  return <Input {...props} />
}

export function DTextArea(props: {
  id?: string
  className?: string
  value?: string
  disabled?: boolean
  onChange?: (event: ChangeEvent<HTMLTextAreaElement>) => void
}) {
  return <Input.TextArea {...props} value={props.value ?? ''} />
}

export function DCheck(props: {
  checked?: boolean
  disabled?: boolean
  onChange?: (event: { target: { checked: boolean } }) => void
  children?: ReactNode
}) {
  return (
    <Checkbox
      checked={props.checked}
      disabled={props.disabled}
      onChange={(event) => props.onChange?.({ target: { checked: event.target.checked } })}
    >
      {props.children}
    </Checkbox>
  )
}

export function DSelect(props: {
  id?: string
  className?: string
  value?: string | number
  disabled?: boolean
  'aria-label'?: string
  onChange?: (event: SelectEvent) => void
  children?: ReactNode
}) {
  const live = useClientControl()
  const reactId = useId()
  const current = props.value === undefined || props.value === null ? '' : String(props.value)
  const controlId = props.id ?? reactId
  const options = optionsFrom(props.children)
  if (current !== '' && !options.some((option) => option.value === current)) options.unshift({ value: current, label: current })
  if (!live) {
    return (
      <select
        id={props.id}
        className={props.className}
        value={current}
        disabled={props.disabled}
        aria-label={props['aria-label']}
        onChange={props.onChange as ((event: ChangeEvent<HTMLSelectElement>) => void) | undefined}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    )
  }
  return (
    <>
      {props['aria-label'] ? (
        <label htmlFor={controlId} className="lmtq-designer-sr">
          {props['aria-label']}
        </label>
      ) : null}
      <Select
        id={controlId}
        className={props.className}
        disabled={props.disabled}
        value={current}
        options={options}
        popupMatchSelectWidth={false}
        getPopupContainer={popupBody}
        onChange={(next) => props.onChange?.({ target: { value: next === undefined || next === null ? '' : String(next) } })}
      />
    </>
  )
}

function optionsFrom(children: ReactNode): { value: string; label: string; disabled?: boolean }[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(child)) return []
    const value = child.props.value === undefined ? '' : String(child.props.value)
    return [{ value, label: textOf(child.props.children) || value, disabled: child.props.disabled }]
  })
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((item) => textOf(item)).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}
