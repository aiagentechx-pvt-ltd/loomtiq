import { luhnValid, Redactor, type RedactionRule } from '../src';
import { ctxFor, FakeProvider, okResponse, singleTenantWorld, step } from './helpers';

/**
 * Sample rules in the shape a country pack supplies: a registration number, the taxpayer
 * number inside it, and a local mobile number with no country prefix.
 */
const sampleIdentifiers: readonly RedactionRule[] = [
  { kind: 'REGISTRATION', pattern: /\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[A-Z]\d\b/g },
  { kind: 'TAXPAYER', pattern: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { kind: 'PHONE', pattern: /\b[6-9]\d{4}[\s-]?\d{5}\b/g },
];

describe('redactor', () => {
  const r = new Redactor();

  it('redacts email addresses', () => {
    const { redacted, counts } = r.redact('write to jane.doe@example.com today');
    expect(redacted).toBe('write to [REDACTED_EMAIL_1] today');
    expect(counts.EMAIL).toBe(1);
  });

  it('redacts phone numbers in international format from several countries', () => {
    for (const phone of ['+44 20 7946 0958', '+1 (415) 555-0132', '+91 98765 43210', '+4915112345678', '+254712345678']) {
      expect(r.redact(`call ${phone} now`).redacted, phone).toBe('call [REDACTED_PHONE_1] now');
    }
  });

  it('keeps short numbers and plain quantities', () => {
    const text = 'Order 1200 units at 3.50 each, ref +12 ok, 2026-11-16';
    expect(r.redact(text).redacted).toBe(text);
  });

  it('redacts card numbers that pass the Luhn check, with or without separators', () => {
    expect(r.redact('card 4111 1111 1111 1111 end').redacted).toBe('card [REDACTED_CARD_1] end');
    expect(r.redact('card 4111-1111-1111-1111 end').redacted).toBe('card [REDACTED_CARD_1] end');
    expect(r.redact('amex 378282246310005').redacted).toBe('amex [REDACTED_CARD_1]');
  });

  it('keeps long digit strings that fail the Luhn check', () => {
    expect(luhnValid('4111111111111112')).toBe(false);
    expect(r.redact('batch 4111 1111 1111 1112 shipped').redacted).toBe('batch 4111 1111 1111 1112 shipped');
  });

  it('redacts IPv4 addresses and secret shaped strings', () => {
    expect(r.redact('host 203.0.113.7 up').redacted).toBe('host [REDACTED_IP_1] up');
    expect(r.redact('key AKIAABCDEFGHIJKLMNOP').redacted).toBe('key [REDACTED_SECRET_1]');
  });

  it('uses one token per distinct value and restores them on request', () => {
    const s = r.session();
    const out = s.redact('a@x.io and b@x.io and a@x.io');
    expect(out).toBe('[REDACTED_EMAIL_1] and [REDACTED_EMAIL_2] and [REDACTED_EMAIL_1]');
    expect(s.restore('reply to [REDACTED_EMAIL_2]')).toBe('reply to b@x.io');
  });

  it('does not treat national identifiers as personal data unless a pack is plugged in', () => {
    const text = 'taxpayer ABCDE1234F and registration 22ABCDE1234F1Z5';
    expect(r.redact(text).redacted).toBe(text);
    const withIdentifiers = new Redactor({ nationalIdentifiers: sampleIdentifiers });
    const out = withIdentifiers.redact(text).redacted;
    expect(out).toContain('[REDACTED_REGISTRATION_');
    expect(out).toContain('[REDACTED_TAXPAYER_');
    expect(out).not.toContain('ABCDE1234F');
  });

  it('redacts a spaced mobile number with the pack, including its country code', () => {
    const withIdentifiers = new Redactor({ nationalIdentifiers: sampleIdentifiers });
    expect(withIdentifiers.redact('call +91 98765 43210').redacted).toBe('call [REDACTED_PHONE_1]');
    expect(withIdentifiers.redact('call 98765 43210').redacted).toBe('call [REDACTED_PHONE_1]');
  });

  it('accepts a custom national identifier rule', () => {
    const custom = new Redactor({
      nationalIdentifiers: [{ kind: 'NATIONALID', pattern: /\b[A-Z]{2}\d{6}\b/g }],
    });
    expect(custom.redact('id AB123456 here').redacted).toBe('id [REDACTED_NATIONALID_1] here');
  });
});

describe('redaction before the provider', () => {
  const secrets = ['jane.doe@example.com', '+44 20 7946 0958', '4111 1111 1111 1111'];

  it('never sends redacted values to the provider, in messages, tool results or tool inputs', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    const request = {
      messages: [
        { role: 'system' as const, content: 'Support desk for jane.doe@example.com' },
        { role: 'user' as const, content: 'Call me on +44 20 7946 0958, card 4111 1111 1111 1111' },
        {
          role: 'assistant' as const,
          content: [{ type: 'tool_use' as const, id: 't1', name: 'lookup', input: { email: 'jane.doe@example.com', nested: ['+44 20 7946 0958'] } }],
        },
        {
          role: 'user' as const,
          content: [{ type: 'tool_result' as const, toolUseId: 't1', content: 'card on file 4111 1111 1111 1111' }],
        },
      ],
    };
    await w.router.complete(ctxFor('t1'), request);
    const wire = JSON.stringify(a.requests);
    for (const secret of secrets) expect(wire).not.toContain(secret);
    expect(wire).toContain('[REDACTED_EMAIL_1]');
    expect(wire).toContain('[REDACTED_CARD_');
    // The caller's request is left untouched.
    expect(JSON.stringify(request)).toContain('jane.doe@example.com');
  });

  it('applies the configured national identifier pack before the provider call', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], {
      routerOptions: { redactor: new Redactor({ nationalIdentifiers: sampleIdentifiers }) },
    });
    await w.router.complete(ctxFor('t1'), {
      messages: [{ role: 'user', content: 'taxpayer ABCDE1234F' }],
    });
    expect(JSON.stringify(a.requests)).not.toContain('ABCDE1234F');
  });

  it('does not restore tokens in the answer by default', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ text: 'Email sent to [REDACTED_EMAIL_1]' })]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    const res = await w.router.complete(ctxFor('t1'), { messages: [{ role: 'user', content: 'mail jane.doe@example.com' }] });
    expect(res.text).toBe('Email sent to [REDACTED_EMAIL_1]');
  });

  it('restores tokens in text and tool call inputs when asked to', async () => {
    const a = new FakeProvider('anthropic', [
      okResponse({
        text: 'Email sent to [REDACTED_EMAIL_1]',
        toolCalls: [{ id: 'c', name: 'send', input: { to: '[REDACTED_EMAIL_1]' } }],
      }),
    ]);
    const w = await singleTenantWorld([a], [step('anthropic')], { routerOptions: { restoreTokens: true } });
    const res = await w.router.complete(ctxFor('t1'), { messages: [{ role: 'user', content: 'mail jane.doe@example.com' }] });
    expect(res.text).toBe('Email sent to jane.doe@example.com');
    expect(res.toolCalls[0]?.input).toEqual({ to: 'jane.doe@example.com' });
  });

  it('can be switched off by the host, and then passes text through unchanged', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { routerOptions: { redact: false } });
    await w.router.complete(ctxFor('t1'), { messages: [{ role: 'user', content: 'jane.doe@example.com' }] });
    expect(JSON.stringify(a.requests)).toContain('jane.doe@example.com');
  });
});
