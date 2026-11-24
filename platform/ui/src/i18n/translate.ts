import { en, type MessageKey, type MessageValues } from './en';

export type { MessageKey, MessageValues };

export function formatMessage(template: string, values?: MessageValues): string {
  if (!values) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}

/** The one message layer. English only. */
export function translate(key: MessageKey, values?: MessageValues): string {
  return formatMessage(en[key], values);
}
