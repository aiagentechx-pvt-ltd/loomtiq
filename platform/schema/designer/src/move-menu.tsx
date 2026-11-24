import { Dropdown } from 'antd'
import { DButton } from './antd-parts.js'

/** antd menu for Move up, Move down, and Move to section. Labels are plain text. */
export function MoveMenu(props: {
  label: string
  disabled?: boolean
  items: readonly { key: string; label: string }[]
  onSelect: (key: string) => void
  container: () => HTMLElement | null
}) {
  return (
    <Dropdown
      disabled={props.disabled}
      destroyOnHidden
      trigger={['click']}
      getPopupContainer={(node) => props.container() ?? node.parentElement ?? node.ownerDocument.body}
      menu={{
        items: props.items.map((item) => ({ key: item.key, label: item.label })),
        onClick: (info) => props.onSelect(info.key),
      }}
    >
      <DButton type="button" className="lmtq-designer-button" disabled={props.disabled}>
        {props.label}
      </DButton>
    </Dropdown>
  )
}
