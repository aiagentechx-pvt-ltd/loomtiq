import { useEffect, useRef, useState } from 'react'
import { blankGrid, type GridDesignerDoc } from '@loomtiq/schema-designer'
import { GridDesigner } from '@loomtiq/schema-designer/grid'
import { HostMarks } from './host-marks.js'

function document(): GridDesignerDoc {
  const doc = blankGrid()
  doc.dataSchema.properties = {
    city: { type: 'string', title: 'City' },
    code: { type: 'string', title: 'Code' },
  }
  doc.gridLayout.rowKey = '/city'
  return doc
}

export function GridDesignerPage() {
  const params = new URLSearchParams(window.location.search)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [portal, setPortal] = useState<HTMLElement | undefined>()
  useEffect(() => {
    if (dialogRef.current) setPortal(dialogRef.current)
  }, [])
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
  const frame = params.get('frame') === '1'
  const narrow = params.get('narrow') === '1'
  const prefix = params.get('prefix') === 'host' ? 'host' : undefined
  const designer = (
    <GridDesigner
      defaultValue={document()}
      theme={theme}
      portalContainer={frame ? undefined : portal}
      locale="en"
      classPrefix={prefix}
      virtualColumns={[{ id: '$status', label: 'Status', type: 'string' }]}
    />
  )
  if (frame) return designer
  return (
    <>
      <HostMarks />
      <p id="host-copy" style={{ color: 'rgb(1, 2, 3)', fontSize: '19px' }}>
        Host page copy
      </p>
      <dialog open ref={dialogRef} aria-label="Grid designer dialog">
        <div className="host-slot" style={{ width: narrow ? 800 : 1280 }}>
          {designer}
        </div>
      </dialog>
      <iframe title="Grid designer frame" src="/?view=grid-designer&frame=1" width={1280} height={720} />
    </>
  )
}
