import type { Template } from './ports';

export type TemplateVariables = Record<string, string | number>;

export class MissingVariableError extends Error {
  constructor(readonly variable: string) {
    super(`Template variable ${variable} was not supplied`);
    this.name = 'MissingVariableError';
  }
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Replaces `{{name}}` placeholders in one pass, so a value that itself contains
 * `{{x}}` is never expanded again. A missing variable is an error, not an empty string.
 */
export function renderText(text: string, variables: TemplateVariables, escape = false): string {
  return text.replace(PLACEHOLDER, (_match, name: string) => {
    const value = variables[name];
    if (value === undefined) throw new MissingVariableError(name);
    const asText = String(value);
    return escape ? escapeHtml(asText) : asText;
  });
}

export interface RenderedTemplate {
  subject?: string;
  body: string;
  format: 'text' | 'html';
  providerTemplateId?: string;
  templateParameters?: string[];
  regulatory: Record<string, string>;
}

export function renderTemplate(template: Template, variables: TemplateVariables): RenderedTemplate {
  const format = template.format ?? 'text';
  const escape = format === 'html';
  return {
    subject: template.subject === undefined ? undefined : renderText(template.subject, variables),
    body: renderText(template.body, variables, escape),
    format,
    providerTemplateId: template.providerTemplateId,
    templateParameters: template.parameterOrder?.map((name) => {
      const value = variables[name];
      if (value === undefined) throw new MissingVariableError(name);
      return String(value);
    }),
    regulatory: { ...(template.regulatory ?? {}) },
  };
}

/** Language candidates in the order they are tried: exact tag, its base language, then the fallbacks. */
export function languageCandidates(preferred: string | undefined, fallbacks: readonly string[]): string[] {
  const out: string[] = [];
  for (const tag of [preferred, ...fallbacks]) {
    if (!tag) continue;
    out.push(tag);
    const base = tag.split('-')[0];
    if (base && base !== tag) out.push(base);
  }
  return [...new Set(out)];
}
