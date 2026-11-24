// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { DSelect } from '../src/antd-parts.js'

afterEach(() => cleanup())

function Harness() {
  const [value, setValue] = useState('legacy')
  return (
    <DSelect aria-label="Kind" value={value} onChange={(event) => setValue(event.target.value)}>
      <option value="text">Text</option>
    </DSelect>
  )
}

describe('designer select fallback', () => {
  it('shows a stored value that is not in the option list until another is picked', async () => {
    const { container } = render(<Harness />)
    expect(await within(container).findByTitle('legacy')).toBeTruthy()
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Kind' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Text' }))
    await waitFor(() => expect(within(container).getByTitle('Text')).toBeTruthy())
  })
})
