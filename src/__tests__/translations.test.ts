import { describe, expect, it } from 'vitest';
import { translations } from '../i18n/translations';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

describe('i18n translations parity', () => {
  it('provides matching keys across English and Bengali translations', () => {
    const enKeys = collectKeys(translations.en).sort();
    const bnKeys = collectKeys(translations.bn).sort();
    expect(enKeys).toEqual(bnKeys);
  });
});
