/** Virtualise once more than 100 rows are rendered. */
export function shouldVirtualize(rowCount: number): boolean {
  if (rowCount > 100) return true
  return false
}
