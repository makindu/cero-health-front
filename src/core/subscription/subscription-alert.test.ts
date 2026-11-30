import { describe, expect, it } from 'vitest';
import { alertMessage, canHide, parseAlert } from './subscription-alert';

const raw = { level: 'warning', code: 'ending', days_left: 5, trial: false, ends_at: '2027-03-28T21:59:59+00:00', access_until: null };
const date = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

describe('subscription-alert', () => {
  it('lit une alerte valide et ignore le reste', () => {
    expect(parseAlert(raw)?.daysLeft).toBe(5);
    expect(parseAlert(null)).toBeNull();
    expect(parseAlert('oups')).toBeNull();
    expect(parseAlert({ level: 'info' })).toBeNull();
  });

  it('choisit la bonne phrase : jours, demain, aujourd\'hui', () => {
    const a = parseAlert(raw)!;
    expect(alertMessage(a, date)).toEqual({ key: 'subscription.ending.days', values: { date: '2027-03-28', days: 5 } });
    expect(alertMessage({ ...a, level: 'danger', daysLeft: 1 }, date).key).toBe('subscription.ending.tomorrow');
    expect(alertMessage({ ...a, level: 'danger', daysLeft: 0 }, date).key).toBe('subscription.ending.today');
  });

  it('distingue essai, grâce et échéance dépassée', () => {
    const a = parseAlert(raw)!;
    expect(alertMessage({ ...a, trial: true }, date).key).toBe('subscription.trial.days');
    expect(alertMessage({ ...a, level: 'danger', code: 'grace', accessUntil: '2027-03-31T21:59:59+00:00' }, date)).toEqual({
      key: 'subscription.grace',
      values: { date: '2027-03-31' },
    });
    expect(alertMessage({ ...a, level: 'danger', code: 'expired', daysLeft: -2 }, date).key).toBe('subscription.expired');
  });

  it('ne permet de masquer que le jaune', () => {
    expect(canHide(parseAlert(raw)!)).toBe(true);
    expect(canHide(parseAlert({ ...raw, level: 'danger' })!)).toBe(false);
  });
});
