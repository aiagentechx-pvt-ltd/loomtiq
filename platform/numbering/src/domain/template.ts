import { NumberingError } from './errors';

/**
 * Template tokens: `{prefix}`, `{fy:yy}`, `{fy:yyyy}`, `{branch}`, `{company}`,
 * `{seq}` and `{seq:6}` (zero-padded to 6 digits). Everything else is literal
 * text made of letters, digits and `/ - _ . # :` and spaces.
 */
export type TemplatePart =
  | { readonly kind: 'literal'; readonly text: string }
  | { readonly kind: 'prefix' | 'branch' | 'company' }
  | { readonly kind: 'fy'; readonly digits: 2 | 4 }
  | { readonly kind: 'seq'; readonly width: number };

export interface ParsedTemplate {
  readonly parts: readonly TemplatePart[];
  readonly usesFiscalYear: boolean;
}

export interface RenderContext {
  readonly prefix: string;
  readonly sequence: number;
  /** Calendar year in which the fiscal year ends. */
  readonly fiscalYearEndYear?: number | null;
  readonly branchCode?: string | null;
  readonly companyCode?: string | null;
}

const MAX_TEMPLATE_LENGTH = 100;
const MAX_SEQUENCE_WIDTH = 18;
const LITERAL = /^[A-Za-z0-9 /\-_.#:]+$/;
const TOKEN = /^(prefix|branch|company|seq|fy)(?::([a-z0-9]*))?$/;

/** Throws `invalid_template` unless the template has exactly one `{seq}` and only known tokens. */
export function parseTemplate(template: string): ParsedTemplate {
  if (template.length === 0 || template.length > MAX_TEMPLATE_LENGTH) {
    throw invalid(`A template has 1 to ${MAX_TEMPLATE_LENGTH} characters.`);
  }
  const parts: TemplatePart[] = [];
  let rest = template;
  while (rest.length > 0) {
    const open = rest.indexOf('{');
    const close = rest.indexOf('}');
    if (close !== -1 && (open === -1 || close < open)) {
      throw invalid('A template has an unmatched "}".');
    }
    if (open === -1) {
      parts.push(literal(rest));
      break;
    }
    if (open > 0) {
      parts.push(literal(rest.slice(0, open)));
    }
    if (close === -1) {
      throw invalid('A template has an unmatched "{".');
    }
    parts.push(token(rest.slice(open + 1, close)));
    rest = rest.slice(close + 1);
  }
  if (parts.filter((part) => part.kind === 'seq').length !== 1) {
    throw invalid('A template needs exactly one {seq} token.');
  }
  return { parts, usesFiscalYear: parts.some((part) => part.kind === 'fy') };
}

function literal(text: string): TemplatePart {
  if (!LITERAL.test(text)) {
    throw invalid(`Literal text "${text}" has a character a document number cannot hold.`);
  }
  return { kind: 'literal', text };
}

function token(body: string): TemplatePart {
  const match = TOKEN.exec(body);
  const name = match?.[1];
  const argument = match?.[2];
  if (name === 'prefix' || name === 'branch' || name === 'company') {
    if (argument === undefined) {
      return { kind: name };
    }
  } else if (name === 'fy' && (argument === 'yy' || argument === 'yyyy')) {
    return { kind: 'fy', digits: argument === 'yy' ? 2 : 4 };
  } else if (name === 'seq') {
    if (argument === undefined) {
      return { kind: 'seq', width: 1 };
    }
    const width = /^[1-9][0-9]?$/.test(argument) ? Number(argument) : 0;
    if (width >= 1 && width <= MAX_SEQUENCE_WIDTH) {
      return { kind: 'seq', width };
    }
  }
  throw invalid(`Unknown template token {${body}}.`);
}

/** Renders one number. A missing branch, company or fiscal year is `missing_context`. */
export function renderTemplate(parsed: ParsedTemplate, context: RenderContext): string {
  return parsed.parts
    .map((part) => {
      switch (part.kind) {
        case 'literal':
          return part.text;
        case 'prefix':
          return context.prefix;
        case 'branch':
          return required(context.branchCode, 'branchCode');
        case 'company':
          return required(context.companyCode, 'companyCode');
        case 'fy': {
          const year = String(required(context.fiscalYearEndYear, 'fiscal year')).padStart(4, '0');
          return part.digits === 2 ? year.slice(-2) : year;
        }
        case 'seq':
          return String(context.sequence).padStart(part.width, '0');
      }
    })
    .join('');
}

function required<T extends string | number>(value: T | null | undefined, name: string): T {
  if (value === undefined || value === null || value === '') {
    throw new NumberingError('missing_context', `The template needs a ${name}.`);
  }
  return value;
}

function invalid(message: string): NumberingError {
  return new NumberingError('invalid_template', message);
}
