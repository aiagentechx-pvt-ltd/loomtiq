import { RJSF_VERSION, TIER_B_ANNOTATIONS, TIER_B_WIDGETS, TIER_C_KEYWORDS, TIER_C_WIDGETS } from '@loomtiq/schema-core'

/** Table 7.5. Plain rjsf keeps the fields and drops lmtq-only behaviour. */
export const PLAIN_RJSF = [
  ['Sections and columns', 'One column, in ui:order.'],
  ['Line-item grid, computed, totals', 'rjsf array field (one block per row, add/remove per ui:options); no totals.'],
  ['Display types, colour rules', 'Normal input; read-only if the schema says readOnly.'],
  ['money, switch widgets', 'Text input holding the decimal string, checkbox.'],
  ['dataset-lookup widget', 'Plain text input holding the key.'],
  ['visibleWhen', 'Field always visible; if/then required rule still enforced.'],
  ['Submit-mode steps, drafts, paste/import', 'All sections on one page; no draft button.'],
  ['x-loomtiq.messages', "rjsf's own Ajv messages."],
] as const

function list(values: Iterable<string>): string {
  return [...values].sort().map((value) => `- \`${value}\``).join('\n')
}

/** Markdown for this package README. Built from the profile sets so the list cannot drift. */
export function gapsMarkdown(): string {
  return `# @loomtiq/schema-conformance

Reference suite for rjsf ${RJSF_VERSION}. \`@rjsf/core\`, \`@rjsf/utils\`, and \`@rjsf/validator-ajv8\` are dev dependencies of this package only. They are not shipped and they are not the schema renderer.

The lists below are generated from the profile checker (\`TIER_B_ANNOTATIONS\`, \`TIER_C_KEYWORDS\`, \`TIER_B_WIDGETS\`, \`TIER_C_WIDGETS\`).

## Tier B

Rendered and validated. The designer shows these read-only. Local \`#/\` \`$ref\`, a type plus \`null\`, \`then\` adding properties, and the alt widgets are in this tier.

Annotations:

${list(TIER_B_ANNOTATIONS)}

Widgets:

${list(TIER_B_WIDGETS)}

## Tier C

Not supported in v1. \`validateDefinition\` returns \`UNSUPPORTED_KEYWORD\`. The renderer shows an error panel and does not draw a partial form. Storage can still hold the document.

Keywords:

${list(TIER_C_KEYWORDS)}

Widgets and file data:

${list(TIER_C_WIDGETS)}

\`format: data-url\` is tier C as well.

## What plain rjsf shows

| Extension | In plain rjsf ${RJSF_VERSION} |
| --- | --- |
${PLAIN_RJSF.map(([extension, plain]) => `| ${extension} | ${plain} |`).join('\n')}

## Tests

\`\`\`bash
pnpm exec nx run schema-conformance:test --output-style=static
pnpm exec nx run schema-playground:e2e   # Playwright, including the rjsf browser check
\`\`\`
`
}
