/** Périodes prédéfinies pour les rapports (jours civils locaux, AAAA-MM-JJ). */
export type PeriodPreset = 'today' | 'thisMonth' | 'lastMonth' | 'thisYear';
export const civilDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function presetRange(preset: PeriodPreset, now: Date): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case 'today': return { from: civilDay(now), to: civilDay(now) };
    case 'thisMonth': return { from: civilDay(new Date(y, m, 1)), to: civilDay(new Date(y, m + 1, 0)) };
    case 'lastMonth': return { from: civilDay(new Date(y, m - 1, 1)), to: civilDay(new Date(y, m, 0)) };
    case 'thisYear': return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
}
