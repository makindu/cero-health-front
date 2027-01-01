import { describe, expect, it } from 'vitest';
import { linkFrom } from './billing-api';

describe('nom de l\'acte dans la liste des factures', () => {
  it('reprend le nom fourni par le serveur pour un acte prescrit', () => {
    expect(linkFrom({ id: 1, source_type: 'act_order', detail: 'Massage d\'un segment', total_minor: 180 }).detail).toBe('Massage d\'un segment');
  });
  it('n\'invente rien quand le serveur n\'en donne pas', () => {
    expect(linkFrom({ id: 2, source_type: 'consultation', detail: null }).detail).toBeUndefined();
    expect(linkFrom({ id: 3, source_type: 'lab_order' }).detail).toBeUndefined();
  });
});
