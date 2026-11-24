/** Host globals used by core. The package does not depend on the DOM library. */
interface AbortSignal {
  readonly aborted: boolean
}

interface TextEncoder {
  encode(input?: string): Uint8Array
}

declare const TextEncoder: new () => TextEncoder

declare function structuredClone<T>(value: T): T

declare module 'ajv-formats/dist/formats.js' {
  export const fullFormats: Record<string, unknown>
}
