import { createContext, useContext, type ReactNode } from 'react'
import type { SchemaDataSource } from '@loomtiq/schema-core'

const LookupSourcesContext = createContext<readonly SchemaDataSource[] | undefined>(undefined)

export function LookupSourcesProvider({
  sources,
  children,
}: {
  sources: readonly SchemaDataSource[] | undefined
  children: ReactNode
}) {
  return <LookupSourcesContext.Provider value={sources}>{children}</LookupSourcesContext.Provider>
}

export function useLookupSources(): readonly SchemaDataSource[] | undefined {
  return useContext(LookupSourcesContext)
}
