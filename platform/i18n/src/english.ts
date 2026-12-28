import { en, type MessageKey, type MessageValues } from './en';

export { en, type MessageKey, type MessageValues };

export function formatMessage(template: string, values?: MessageValues): string {
  if (!values) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}

/** Reads a message in English. The web app loads this file, so that it leaves out the translations. */
export function translate(key: MessageKey, values?: MessageValues): string {
  return formatMessage(en[key], values);
}
