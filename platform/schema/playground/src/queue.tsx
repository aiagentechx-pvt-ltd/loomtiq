import { useState } from 'react'
import { SchemaGrid } from '@loomtiq/schema-grid'
import { perfRows, queueProps } from './fixture.js'

export function QueuePage({ theme: themeProp }: { theme?: 'light' | 'dark' }) {
  const params = new URLSearchParams(window.location.search)
  const initial = themeProp ?? (params.get('theme') === 'dark' ? 'dark' : 'light')
  const many = params.get('rows') === '10000'
  const server = params.get('mode') === 'server'
  const totalParam = params.get('total')
  const total = totalParam === null ? undefined : Number(totalParam)
  const [theme, setTheme] = useState<'light' | 'dark'>(initial)
  const rows = many ? perfRows(10_000) : queueProps.rows
  return (
    <>
      <p id="host-copy" style={{ color: 'rgb(1, 2, 3)', fontSize: '19px' }}>
        Host page copy
      </p>
      <div className="host-toolbar">
        <button type="button" onClick={() => setTheme('light')}>
          Light
        </button>
        <button type="button" onClick={() => setTheme('dark')}>
          Dark
        </button>
      </div>
      <div style={{ height: '640px' }}>
        <SchemaGrid
          {...queueProps}
          rows={rows}
          hasMore={server || many ? false : queueProps.hasMore}
          theme={theme}
          mode={server ? 'server' : 'client'}
          total={server && Number.isInteger(total) ? total : undefined}
          totalIsEstimate={server && params.get('estimate') === '1'}
        />
      </div>
    </>
  )
}
