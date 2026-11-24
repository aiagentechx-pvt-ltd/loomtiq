export function newestVersion(versions: string | readonly unknown[]): string | undefined
export function checkBump(input: {
  pin: string
  newest: string | undefined
  run: (version: string) => Promise<void> | void
  write: (text: string) => void
}): Promise<string>
