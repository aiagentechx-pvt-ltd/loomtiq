/**
 * Decision logic for trying a newer @rjsf 6.x against the conformance suite without changing the pin.
 * A failing `run` throws before the warning line, so a candidate is not supported until someone reviews it.
 */

export function newestVersion(versions) {
  const list = (Array.isArray(versions) ? versions : [versions]).filter((item) => typeof item === 'string')
  return list.sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).at(-1)
}

/**
 * Runs the suite only when `newest` is ahead of `pin`. The returned pin is the
 * one that was passed in.
 */
export async function checkBump({ pin, newest, run, write }) {
  if (!newest) throw new Error('no @rjsf/core 6.x version found')
  if (newest === pin) {
    write(`Pinned @rjsf/core@${pin} is the newest 6.x.\n`)
    return pin
  }
  write(`Trying @rjsf/core@${newest}. The pin stays ${pin}.\n`)
  await run(newest)
  write(
    `::warning title=rjsf bump candidate::@rjsf/core@${newest} passed the conformance suite, including Playwright. The pin stays ${pin}. Review the generated key list before changing it.\n`,
  )
  return pin
}
