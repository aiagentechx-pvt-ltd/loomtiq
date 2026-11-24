import { fireEvent, screen, waitFor } from '@testing-library/react'

/** Sets a labeled designer control. Text fields take a change event. antd Select opens and clicks the option. */
export async function choose(label: string | RegExp, value: string) {
  const node = screen.getByLabelText(label)
  if (node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && node.getAttribute('role') !== 'combobox') || node instanceof HTMLSelectElement) {
    fireEvent.change(node, { target: { value } })
    return
  }
  const selector = node.closest('.ant-select')?.querySelector('.ant-select-selector') ?? node
  fireEvent.mouseDown(selector)
  await waitFor(() => {
    const option = screen.getAllByTitle(value).find((item) => item.classList.contains('ant-select-item-option'))
    if (!option) throw new Error(`No option titled ${value}`)
    fireEvent.click(option)
  })
}

/**
 * Like `choose`, but clicks the option inside the dropdown that belongs to this select.
 * antd keeps earlier dropdowns in the document, and two selects can offer the same option.
 */
export async function chooseOwn(label: string | RegExp, value: string) {
  const node = screen.getByLabelText(label)
  fireEvent.mouseDown(node.closest('.ant-select')?.querySelector('.ant-select-selector') ?? node)
  await waitFor(() => {
    const list = document.getElementById(node.getAttribute('aria-controls') ?? '')
    const popup = list?.closest('.ant-select-dropdown')
    if (!popup) throw new Error('The dropdown is not open')
    const option = [...popup.querySelectorAll('.ant-select-item-option')].find((item) => item.getAttribute('title') === value)
    if (!option) throw new Error(`No option titled ${value}`)
    fireEvent.click(option)
  })
}
