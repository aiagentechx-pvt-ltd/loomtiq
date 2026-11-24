// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { SchemaForm } from '../src/index.js'

const dataSchema = {
  type: 'object',
  title: 'Sheet',
  properties: {
    lines: {
      type: 'array',
      title: 'Lines',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sku: { type: 'string', title: 'SKU' },
          qty: { type: 'number', title: 'Qty' },
          note: { type: 'string', title: 'Note' },
        },
      },
    },
  },
}

const uiSchema = {
  lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'sku' }, { field: 'qty' }, { field: 'note' }] } } },
}

afterEach(cleanup)

describe('input sheet', () => {
  it('shows the rejected row and adds a formula only after confirm', async () => {
    render(
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={uiSchema}
        mode="submit"
        label="Sheet"
        value={{ lines: [{ sku: 'OLD', qty: 1, note: 'n' }] }}
      />,
    )
    const grid = document.querySelector('.lmtq-form-lines')
    expect(grid).toBeTruthy()
    fireEvent.paste(grid as Element, {
      clipboardData: { getData: () => 'sku\tqty\tnote\nBAD\t=SUM(A1)\tn' },
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('=SUM(A1)')
    expect(screen.queryByRole('button', { name: 'Add rows' })).toBeNull()
    expect(screen.getByLabelText('SKU')).toHaveValue('OLD')
    expect(document.querySelector('img')).toBeNull()

    const markup = '<img src=x onerror=alert(1)>'
    fireEvent.paste(grid as Element, {
      clipboardData: { getData: () => `sku\tqty\tnote\nNEW\t2\t${markup}` },
    })
    expect(await screen.findByRole('status')).toHaveTextContent('1 rows ready')
    fireEvent.click(screen.getByRole('button', { name: 'Add rows' }))
    expect(screen.getAllByLabelText('SKU').map((input) => (input as HTMLInputElement).value)).toEqual(['OLD', 'NEW'])
    expect(screen.getAllByLabelText('Note').map((input) => (input as HTMLInputElement).value)).toContain(markup)
    expect(document.querySelector('img')).toBeNull()

    const user = userEvent.setup()
    const file = new File(['sku,qty,note\nZ,nope,x'], 'rows.csv', { type: 'text/csv' })
    await user.upload(screen.getByLabelText('CSV file'), file)
    expect(await screen.findByRole('alert')).toHaveTextContent('nope')
    expect(screen.getAllByLabelText('SKU')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Add rows' })).toBeNull()
  })
})
