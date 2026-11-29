import { describe, expect, it } from 'vitest';
import { isDismissed, isIos } from './pwa';

describe('PWA', () => {
  it('reconnaît iPhone et iPad (y compris iPadOS qui se présente comme un Mac)', () => {
    expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5)).toBe(true);
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
    expect(isIos('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe(false);
    expect(isIos('Mozilla/5.0 (Linux; Android 14)', 5)).toBe(false);
  });

  it('ne repropose l’installation qu’après 14 jours', () => {
    const now = Date.UTC(2026, 11, 1);
    expect(isDismissed(null, now)).toBe(false);
    expect(isDismissed('abc', now)).toBe(false);
    expect(isDismissed(String(now - 3 * 86_400_000), now)).toBe(true);
    expect(isDismissed(String(now - 15 * 86_400_000), now)).toBe(false);
  });
});
