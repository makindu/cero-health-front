import { describe, expect, it } from 'vitest';
import { queriesToRefresh } from './live-sync';

describe('temps réel des cas sociaux', () => {
  it('relit l\'écran des cas sociaux quand un cas ou son historique change', () => {
    expect(queriesToRefresh([{ entity: 'social_cases' }])).toEqual(['social-cases']);
    expect(queriesToRefresh([{ entity: 'social_case_events', op: 'created' }])).toEqual(['social-cases']);
  });
});
