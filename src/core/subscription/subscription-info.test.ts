import { describe, expect, it } from 'vitest';
import { parseInfo } from './subscription-alert';

describe('parseInfo', () => {
  it('lit le forfait, le proprietaire et l\'alerte', () => {
    const i = parseInfo({ plan_name: ' Professionnel ', is_owner: true, alert: { level: 'warning', code: 'ending', days_left: 5 } });
    expect(i.planName).toBe('Professionnel');
    expect(i.isOwner).toBe(true);
    expect(i.alert?.daysLeft).toBe(5);
  });

  it('prend des valeurs sures quand les champs manquent ou sont invalides', () => {
    expect(parseInfo({})).toEqual({ alert: null, planName: null, isOwner: false });
    expect(parseInfo({ plan_name: ['x'], is_owner: 'oui', alert: 'oups' })).toEqual({ alert: null, planName: null, isOwner: false });
    expect(parseInfo(null).isOwner).toBe(false);
  });
});