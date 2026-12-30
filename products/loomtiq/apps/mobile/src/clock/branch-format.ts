/** An instant as the options word it in `timeZone`; without a zone, or with one this device does not know, on its own clock. */
export function formatAtBranch(
  instant: Date,
  timeZone: string | null | undefined,
  options: Intl.DateTimeFormatOptions,
): string {
  const formatIn = (zone?: string) =>
    new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone }).format(instant);
  try {
    return formatIn(timeZone ?? undefined);
  } catch (error) {
    // An old handheld may not know a newer zone name; its own clock must do, or the screen cannot open.
    if (error instanceof RangeError) return formatIn();
    throw error;
  }
}
