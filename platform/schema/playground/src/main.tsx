import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider, theme } from 'antd'
import 'antd/dist/reset.css'
import '@loomtiq/schema-core/tokens.css'
import '@loomtiq/schema-form/form.css'
import '@loomtiq/schema-grid/grid.css'
import '@loomtiq/schema-designer/style.css'
import { CspPage } from './csp-page.js'
import { DesignerPage } from './designer-page.js'
import { EmbedGuestPage } from './embed-guest-page.js'
import { EmbedPage } from './embed-page.js'
import { GridDesignerPage } from './grid-designer-page.js'
import { FormPage } from './form-page.js'
import { HostMarks } from './host-marks.js'
import { LineCommitPage } from './line-commit-page.js'
import { LinesPage } from './lines-page.js'
import { LookupPage } from './lookup-page.js'
import { QueuePage } from './queue.js'
import { RowsPage } from './rows-page.js'
import { SheetPage } from './sheet-page.js'
import { EditorsPage } from './editors-page.js'

const root = document.getElementById('root')
const view = new URLSearchParams(window.location.search).get('view')
const page =
  view === 'form' ? (
    <FormPage />
  ) : view === 'lines' ? (
    <LinesPage />
  ) : view === 'line-commit' ? (
    <LineCommitPage />
  ) : view === 'designer' ? (
    <DesignerPage />
  ) : view === 'grid-designer' ? (
    <GridDesignerPage />
  ) : view === 'marks' ? (
    <HostMarks />
  ) : view === 'sheet' ? (
    <SheetPage />
  ) : view === 'lookup' ? (
    <LookupPage />
  ) : view === 'csp' ? (
    <CspPage />
  ) : view === 'embed' ? (
    <EmbedPage />
  ) : view === 'embed-guest' ? (
    <EmbedGuestPage />
  ) : view === 'rows' ? (
    <RowsPage />
  ) : view === 'editors' ? (
    <EditorsPage />
  ) : (
    <QueuePage />
  )
const mode = new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light'
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ConfigProvider
        theme={{
          algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
          token: { colorPrimary: '#1d4ed8' },
          cssVar: { key: mode === 'dark' ? 'lmtq-dark' : 'lmtq' },
        }}
      >
        {page}
      </ConfigProvider>
    </StrictMode>,
  )
}
