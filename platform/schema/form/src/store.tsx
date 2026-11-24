import { createContext, useContext, type ReactNode } from 'react'

export interface RecordApi {
  record: unknown
  /** The record react-hook-form has now, including writes from this turn. */
  readRecord: () => unknown
  setPointer: (pointer: string, value: unknown) => void
  registerLine: (arrayPointer: string, scrollTo: (index: number) => void) => () => void
  scrollLine: (arrayPointer: string, index: number) => void
}

const RecordContext = createContext<RecordApi | null>(null)

export function RecordProvider({ value, children }: { value: RecordApi; children: ReactNode }) {
  return <RecordContext.Provider value={value}>{children}</RecordContext.Provider>
}

export function useRecord(): RecordApi {
  return useContext(RecordContext) ?? missingRecord()
}

function missingRecord(): RecordApi {
  throw new Error('Form fields render inside a form')
}
