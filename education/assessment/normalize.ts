/** Conservative Unicode normalization: no translation, transliteration or fuzzy matching. */
export function normalizeAnswerText(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ')
    .replace(/[.!?।]+$/gu, '').trim()
    .toLocaleLowerCase('en');
}

export function safeTextValue(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 2_000
    && !!value.trim() && !/[\u0000-\u0008\u000b\u000e-\u001f]/u.test(value);
}
