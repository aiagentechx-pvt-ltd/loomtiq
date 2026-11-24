import { Select } from 'antd'
import { useClientControl } from './client-control.js'
import { popupBody } from './theme.js'

export function ViewSelect({
  value,
  views,
  onChange,
}: {
  value: string
  views: readonly { id: string; name: string }[]
  onChange: (id: string) => void
}) {
  const live = useClientControl()
  if (!live) {
    return (
      <select aria-label="Saved view" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Layout default</option>
        {views.map((view) => (
          <option key={view.id} value={view.id}>
            {view.name}
          </option>
        ))}
      </select>
    )
  }
  return (
    <Select
      aria-label="Saved view"
      value={value}
      popupMatchSelectWidth={false}
      getPopupContainer={popupBody}
      options={[{ value: '', label: 'Layout default' }, ...views.map((view) => ({ value: view.id, label: view.name }))]}
      onChange={(next) => onChange(next)}
    />
  )
}
