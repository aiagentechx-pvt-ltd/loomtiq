import { useEffect, useRef, useState } from 'react'
import { FormDesigner } from '@loomtiq/schema-designer/form'
import { blankDocument } from '@loomtiq/schema-designer'
import { HostMarks } from './host-marks.js'

export function DesignerPage() {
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
    <FormDesigner
      defaultValue={blankDocument()}
      theme={theme}
      portalContainer={frame ? undefined : portal}
      locale="en"
      classPrefix={prefix}
    />
  )
  if (frame) return designer
  return (
    <>
      <HostMarks />
      <p id="host-copy" style={{ color: 'rgb(1, 2, 3)', fontSize: '19px' }}>
        Host page copy
      </p>
      <dialog open ref={dialogRef} aria-label="Designer dialog">
        <div className="host-slot" style={{ width: narrow ? 800 : 1280 }}>
          {designer}
        </div>
      </dialog>
      <iframe title="Designer frame" src="/?view=designer&frame=1" width={1280} height={720} />
    </>
  )
}
