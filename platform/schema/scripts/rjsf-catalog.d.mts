export interface RjsfCatalog {
  uiKeys: string[]
  widgetMap: Record<string, string[]>
  components: string[]
}
export function extractRjsfCatalog(): RjsfCatalog
export function rjsfVersion(): string
export function renderCatalogModule(catalog?: RjsfCatalog, version?: string): string
export const RJSF_VERSION: string
