/** Server mode shows this string. It never reads the loaded row length. */
export function hostRowCount(total: unknown, estimate: boolean | undefined): string {
  if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) return 'The host did not provide a row count'
  const hostTotal = total
  if (estimate === true) return `About ${hostTotal} rows`
  return `${hostTotal} rows`
}
