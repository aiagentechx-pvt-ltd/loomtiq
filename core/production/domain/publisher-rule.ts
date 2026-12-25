/** Two people stand behind a published version: whoever wrote it cannot publish it (ADR-0039 Q4). */
export function mayPublish(version: { readonly authorId: string }, publisherId: string): boolean {
  return version.authorId !== publisherId;
}
