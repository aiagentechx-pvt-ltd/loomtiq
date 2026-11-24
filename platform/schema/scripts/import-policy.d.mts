export interface ImportPattern {
  regex?: string
  message?: string
}
export function coreImportRegex(maxParents: number): string
export function gridImportRegex(maxParents: number): string
export function formImportRegex(maxParents: number): string
export function designerImportRegex(maxParents: number): string
export function designerImportPatterns(maxParents: number): { regex: string; message: string }[]
export function hostImportPatterns(maxParents: number): { regex: string; message: string }[]
export function specifierBlocked(patterns: readonly (ImportPattern | string)[], spec: string): boolean
export function specifiersIn(source: string): string[]
export function sourceFiles(dir: string): string[]
export function importOffenders(packageRoot: string, patterns: readonly (ImportPattern | string)[]): string[]
