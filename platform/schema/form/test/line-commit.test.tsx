// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaForm, type FormAnnotation, type LineCommit, type LineCommitResult } from '../src/index.js'
import { clearFormModelCache } from '../src/model.js'

const here = dirname(fileURLToPath(import.meta.url))

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  title: 'Lines',
  properties: {
    lines: {
      type: 'array',
      title: 'Lines',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', title: 'Id' },
          version: { type: 'number', title: 'Version' },
          batch_no: { type: 'string', title: 'Batch' },
          qty: { type: 'number', title: 'Qty' },
        },
      },
    },
  },
}

function uiSchema(lines?: { rowKey?: string; rowVersion?: string }) {
  return {
    lines: {
      'ui:loomtiq': {
        ...(lines ? { lines } : {}),
        grid: { columns: [{ field: 'batch_no' }, { field: 'qty' }, { field: 'version' }] },
      },
    },
  }
}

const value = {
  lines: [
    { id: 'a', version: 1, batch_no: 'S1', qty: 1 },
    { id: 'b', version: 1, batch_no: 'S2', qty: 2 },
  ],
}

afterEach(() => {
  cleanup()
  clearFormModelCache()
  document.head.querySelectorAll('style').forEach((node) => node.remove())
})

function installStyles() {
  const tokens = readFileSync(join(here, '../../core/src/theme/tokens.css'), 'utf8')
  const form = readFileSync(join(here, '../src/form.css'), 'utf8')
  const style = document.createElement('style')
  style.textContent = `${tokens}\n${form}`
  document.head.append(style)
}

describe('per-row line commit', () => {
  it('saves two rows independently from the keyboard and from paste, and replaces the saved row', async () => {
    const user = userEvent.setup()
    const seen: LineCommit[] = []
    const onLineCommit = vi.fn(async (commit: LineCommit) => {
      seen.push(commit)
      if (commit.rowKey === 'b') return undefined as never
      return { ok: true as const, row: { ...commit.value, version: 2 } }
    })
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })}
        value={value}
        onLineCommit={onLineCommit}
      />,
    )
    const batches = screen.getAllByLabelText('Batch')
    await user.clear(batches[0]!)
    await user.type(batches[0]!, 'B7')
    expect(screen.getByText('Edited')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Save row a' }))
    await waitFor(() => expect(screen.getAllByLabelText('Version')[0]).toHaveValue('2'))
    expect(seen[0]).toMatchObject({
      pointer: '/lines',
      index: 0,
      rowKey: 'a',
      rowVersion: 1,
      changed: ['/batch_no'],
    })
    expect(seen[0]?.value.batch_no).toBe('B7')
    expect(screen.getByText('Saved')).toBeTruthy()

    const second = screen.getAllByLabelText('Batch')[1]!
    await user.click(second)
    await user.clear(second)
    await user.paste('B9')
    expect(second).toHaveValue('B9')
    await user.click(screen.getByRole('button', { name: 'Save row b' }))
    await waitFor(() => expect(screen.getAllByText('Saved')).toHaveLength(2))
    expect(onLineCommit).toHaveBeenCalledTimes(2)
    expect(seen[1]).toMatchObject({ pointer: '/lines', index: 1, rowKey: 'b', rowVersion: 1, changed: ['/batch_no'] })
    expect(seen[1]?.value.batch_no).toBe('B9')
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('B7')
    expect(screen.getAllByLabelText('Version')[1]).toHaveValue('1')
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('B9')
  })

  it('failed save keeps that row\'s edits', async () => {
    const user = userEvent.setup()
    const onLineCommit = vi.fn(async (commit: LineCommit) => {
      if (commit.rowKey === 'a') {
        return {
          ok: false as const,
          message: 'Batch was refused',
          errors: [{ pointer: '/batch_no', keyword: 'conflict', message: 'Batch is taken', params: {} }],
        }
      }
      return { ok: true as const, row: { ...commit.value, version: 4 } }
    })
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })}
        value={value}
        onLineCommit={onLineCommit}
      />,
    )
    const batches = screen.getAllByLabelText('Batch')
    await user.clear(batches[0]!)
    await user.type(batches[0]!, 'B7')
    await user.clear(batches[1]!)
    await user.type(batches[1]!, 'B9')
    await user.click(screen.getByRole('button', { name: 'Save row a' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Batch was refused'))
    expect(screen.getByText('Batch is taken')).toBeTruthy()
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('B7')
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('B9')
    expect(screen.getAllByText('Batch was refused')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Save row b' }))
    await waitFor(() => expect(screen.getAllByLabelText('Version')[1]).toHaveValue('4'))
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('B7')
    expect(screen.getByText('Batch was refused')).toBeTruthy()
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('B9')

    await user.click(screen.getByRole('button', { name: 'Discard row a' }))
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('S1')
    expect(screen.queryByText('Batch was refused')).toBeNull()
    expect(screen.queryByText('Batch is taken')).toBeNull()
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('B9')
  })

  it('stale line reply does not overwrite the reordered row', async () => {
    const user = userEvent.setup()
    let resolveSave: (result: LineCommitResult) => void = () => {}
    const onLineCommit = vi.fn(
      () =>
        new Promise<LineCommitResult>((resolve) => {
          resolveSave = resolve
        }),
    )
    const ui = uiSchema({ rowKey: '/id', rowVersion: '/version' })
    const { rerender } = render(<SchemaForm dataSchema={dataSchema} uiSchema={ui} value={value} onLineCommit={onLineCommit} />)
    const batch = screen.getAllByLabelText('Batch')[0]!
    await user.clear(batch)
    await user.type(batch, 'B7')
    await user.click(screen.getByRole('button', { name: 'Save row a' }))
    const reordered = {
      lines: [
        { id: 'b', version: 1, batch_no: 'S2', qty: 2 },
        { id: 'a', version: 3, batch_no: 'FRESH', qty: 1 },
      ],
    }
    rerender(<SchemaForm dataSchema={dataSchema} uiSchema={ui} value={reordered} onLineCommit={onLineCommit} />)
    await act(async () => {
      resolveSave({ ok: true, row: { id: 'a', version: 9, batch_no: 'REPLACED', qty: 1 } })
    })
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('S2')
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('FRESH')
    expect(screen.getAllByLabelText('Version')[0]).toHaveValue('1')
    expect(screen.getAllByLabelText('Version')[1]).toHaveValue('3')
    expect(screen.queryByDisplayValue('REPLACED')).toBeNull()
  })

  it('two line saves resolved in the same tick both stick', async () => {
    const user = userEvent.setup()
    const pending = new Map<string, (result: LineCommitResult) => void>()
    const onLineCommit = vi.fn(
      (commit: LineCommit) =>
        new Promise<LineCommitResult>((resolve) => {
          pending.set(commit.rowKey, resolve)
        }),
    )
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })}
        value={value}
        onLineCommit={onLineCommit}
      />,
    )
    const batches = screen.getAllByLabelText('Batch')
    await user.clear(batches[0]!)
    await user.type(batches[0]!, 'B7')
    await user.clear(batches[1]!)
    await user.type(batches[1]!, 'B9')
    await user.click(screen.getByRole('button', { name: 'Save row a' }))
    await user.click(screen.getByRole('button', { name: 'Save row b' }))
    await act(async () => {
      pending.get('a')!({ ok: true, row: { id: 'a', version: 3, batch_no: 'B7', qty: 1 } })
      pending.get('b')!({ ok: true, row: { id: 'b', version: 5, batch_no: 'B9', qty: 2 } })
    })
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('B7')
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('B9')
    expect(screen.getAllByLabelText('Version')[0]).toHaveValue('3')
    expect(screen.getAllByLabelText('Version')[1]).toHaveValue('5')
  })

  it('leaves the line grid unchanged when onLineCommit is absent', async () => {
    const user = userEvent.setup()
    render(<SchemaForm dataSchema={dataSchema} uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })} value={value} />)
    const batch = screen.getAllByLabelText('Batch')[0]!
    await user.clear(batch)
    await user.type(batch, 'B7')
    expect(batch).toHaveValue('B7')
    expect(screen.queryByRole('button', { name: /Save row/ })).toBeNull()
    expect(screen.queryByText('Edited')).toBeNull()
    expect(screen.queryByText('This line grid has no rowKey, so a row cannot be saved')).toBeNull()
  })

  it('a thrown save keeps that row\'s edits', async () => {
    const user = userEvent.setup()
    let attempt = 0
    const onLineCommit = vi.fn(async () => {
      attempt += 1
      if (attempt === 1) throw new Error('socket down')
      return { ok: true as const, row: null as unknown as Record<string, unknown> }
    })
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })}
        value={value}
        onLineCommit={onLineCommit}
      />,
    )
    const batch = screen.getAllByLabelText('Batch')[0]!
    await user.clear(batch)
    await user.type(batch, 'B7')
    await user.click(screen.getByRole('button', { name: 'Save row a' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This row could not be saved'))
    expect(batch).toHaveValue('B7')
    expect(screen.queryByText('socket down')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save row a' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The saved row was not an object'))
    expect(screen.getAllByLabelText('Batch')[0]).toHaveValue('B7')
    expect(screen.getAllByLabelText('Batch')[1]).toHaveValue('S2')
  })

  it('does not invent a key for an empty or duplicate row', async () => {
    const onLineCommit = vi.fn()
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })}
        value={{
          lines: [
            { id: '', version: 1, batch_no: 'S1', qty: 1 },
            { id: 'same', version: 1, batch_no: 'S2', qty: 2 },
            { id: 'same', version: 1, batch_no: 'S3', qty: 3 },
          ],
        }}
        onLineCommit={onLineCommit}
      />,
    )
    expect(screen.getByText('This row has no value for rowKey /id')).toBeTruthy()
    expect(screen.getAllByText('Duplicate row key "same"')).toHaveLength(2)
    for (const button of screen.getAllByRole('button', { name: /Save row/ })) expect(button).toBeDisabled()
    expect(onLineCommit).not.toHaveBeenCalled()
  })

  it('a line grid without a rowKey does not invent a key', async () => {
    const user = userEvent.setup()
    const onLineCommit = vi.fn()
    render(<SchemaForm dataSchema={dataSchema} uiSchema={uiSchema()} value={value} onLineCommit={onLineCommit} />)
    const batch = screen.getAllByLabelText('Batch')[0]!
    await user.clear(batch)
    await user.type(batch, 'B7')
    expect(screen.getByText('This line grid has no rowKey, so a row cannot be saved')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Save row/ })).toBeNull()
    expect(onLineCommit).not.toHaveBeenCalled()
  })
})

describe('line cell annotations', () => {
  it('shows an annotation on the matching line cell, with tone, description, and keyboard activation', async () => {
    installStyles()
    const user = userEvent.setup()
    const ref = { jump: 'batch-desk' }
    const notes: FormAnnotation[] = [
      { pointer: '/lines/0/batch_no', text: 'Check the mill', tone: 'warn', source: 'Lab', ref },
      { pointer: '/lines/1/qty', text: 'Qty is short', tone: 'error' },
      { pointer: '/lines/0/qty', text: 'Packed yesterday' },
      { pointer: '/absent', text: 'Not on a cell' },
    ]
    const onAnnotationActivate = vi.fn()
    const view = render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id', rowVersion: '/version' })}
        value={value}
        annotations={notes}
        onAnnotationActivate={onAnnotationActivate}
      />,
    )
    const batch = screen.getAllByLabelText('Batch')[0]!
    const warn = screen.getByRole('button', { name: /Check the mill/ })
    expect(warn.className).toContain('lmtq-form-note-warn')
    expect(warn.textContent).toContain('Lab')
    expect(batch.getAttribute('aria-describedby')).toContain(warn.id)
    expect(screen.getByText('Qty is short').closest('.lmtq-form-cell-note')?.className).toContain('lmtq-form-note-error')
    expect(screen.getByText('Packed yesterday').closest('.lmtq-form-cell-note')?.className).toContain('lmtq-form-note-info')
    expect(screen.queryByText('Not on a cell')).toBeNull()
    const qty = screen.getAllByLabelText('Qty')[1]!
    expect(qty.getAttribute('aria-describedby')).toContain(screen.getByText('Qty is short').closest('.lmtq-form-cell-note')?.id)
    warn.focus()
    await user.keyboard('{Enter}')
    expect(onAnnotationActivate).toHaveBeenCalledWith(expect.objectContaining({ pointer: '/lines/0/batch_no', text: 'Check the mill', ref }))
    expect(view.container.innerHTML).not.toContain('batch-desk')
    const result = await axe.run(view.container, { resultTypes: ['violations'] })
    const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
    expect(serious).toEqual([])
  })

  it('annotation text and source stay plain text', () => {
    const markup = '<img src=x onerror=alert(1)>'
    const source = '<b>batch desk</b>'
    const { container } = render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema({ rowKey: '/id' })}
        value={value}
        annotations={[{ pointer: '/lines/0/batch_no', text: markup, source }]}
      />,
    )
    const cell = container.querySelector('[data-pointer="/lines/0/batch_no"]')
    expect(cell?.textContent).toContain(markup)
    expect(cell?.textContent).toContain(source)
    expect(cell?.querySelector('img')).toBeNull()
    expect(cell?.querySelector('b')).toBeNull()
  })
})
