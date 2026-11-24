/**
 * Redaction of personal data before a prompt leaves the process (technical plan D23).
 *
 * The built in rules are country neutral: email, phone numbers in international format
 * (leading `+`), payment card numbers (Luhn checked), IP addresses and secret shaped
 * strings. National identifiers differ per country, so a host plugs them in as
 * `RedactionRule` lists from a country pack. This building block ships none (rule 8).
 *
 * Matching is regex based and errs towards redacting too much. It does not detect free
 * text names or addresses. One `RedactionSession` covers one request: the same value gets
 * the same token everywhere in that request, and tokens never carry over between requests.
 */

export interface RedactionRule {
  /** Label used in the token and in the counts, for example `EMAIL`. */
  kind: string;
  pattern: RegExp;
  /** Return false to keep a match that is a false positive. */
  validate?: (match: string) => boolean;
}

export function luhnValid(digits: string): boolean {
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

const digitCount = (s: string): number => s.replace(/\D/g, '').length;

const CARD: RedactionRule = {
  kind: 'CARD',
  pattern: /\b(?:\d[ -]?){11,18}\d\b/g,
  validate: (m) => luhnValid(m.replace(/[ -]/g, '')),
};

const PHONE: RedactionRule = {
  kind: 'PHONE',
  pattern: /\+\d[\d\s().-]{6,18}\d/g,
  validate: (m) => {
    const n = digitCount(m);
    return n >= 8 && n <= 15;
  },
};

const EMAIL: RedactionRule = { kind: 'EMAIL', pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi };

const IPV4: RedactionRule = {
  kind: 'IP',
  pattern: /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g,
};

const SECRETS: RedactionRule[] = [
  { kind: 'SECRET', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'SECRET', pattern: /\bsk_[A-Za-z0-9_]{20,}\b/g },
  { kind: 'SECRET', pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'SECRET', pattern: /\bgh[pous]_[A-Za-z0-9]{36}\b/g },
];

/** Country neutral rules, in the order they run. */
export const DEFAULT_RULES: readonly RedactionRule[] = [CARD, EMAIL, PHONE, IPV4, ...SECRETS];

export interface RedactorOptions {
  /** Rules for national identifiers. They run after international phone numbers and cards. */
  nationalIdentifiers?: readonly RedactionRule[];
  /** Replaces the default rules. Rarely needed. */
  rules?: readonly RedactionRule[];
}

export class RedactionSession {
  private readonly forward = new Map<string, string>();
  private readonly tokens = new Map<string, string>();
  /** Entities redacted per kind. Safe to log; it holds no values. */
  readonly counts: Record<string, number> = {};

  constructor(private readonly rules: readonly RedactionRule[]) {}

  redact(input: string): string {
    let out = input;
    for (const rule of this.rules) {
      const pattern = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`);
      out = out.replace(pattern, (match: string) => {
        if (rule.validate && !rule.validate(match)) return match;
        const known = this.forward.get(match);
        if (known) return known;
        this.counts[rule.kind] = (this.counts[rule.kind] ?? 0) + 1;
        const token = `[REDACTED_${rule.kind}_${this.tokens.size + 1}]`;
        this.tokens.set(token, match);
        this.forward.set(match, token);
        return token;
      });
    }
    return out;
  }

  /** Put the original values back where the model echoed a token. Opt in only. */
  restore(text: string): string {
    let out = text;
    for (const [token, value] of this.tokens) out = out.split(token).join(value);
    return out;
  }

  get hasTokens(): boolean {
    return this.tokens.size > 0;
  }
}

export class Redactor {
  private readonly rules: readonly RedactionRule[];

  constructor(options: RedactorOptions = {}) {
    const base = options.rules ?? DEFAULT_RULES;
    const national = options.nationalIdentifiers ?? [];
    // Order matters. Phone numbers start with `+`, so they go first and a long international
    // number is not mistaken for a card. Cards go before national identifiers so a long
    // number is not consumed by a shorter identifier rule.
    const phones = base.filter((r) => r.kind === 'PHONE');
    const cards = base.filter((r) => r.kind === 'CARD');
    const others = base.filter((r) => r.kind !== 'PHONE' && r.kind !== 'CARD');
    this.rules = [...phones, ...cards, ...national, ...others];
  }

  session(): RedactionSession {
    return new RedactionSession(this.rules);
  }

  /** One-shot convenience for a single string. */
  redact(input: string): { redacted: string; counts: Record<string, number> } {
    const s = this.session();
    const redacted = s.redact(input);
    return { redacted, counts: s.counts };
  }
}
