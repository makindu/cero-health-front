import { describe, expect, it } from 'vitest';
import type { Patient } from './data';
import { findDuplicatesOf, findNameMatches } from './duplicates';

const mk = (id: string, fullName: string, extra: Partial<Patient> = {}): Patient => ({
  id, fileNumber: `DOS-${id}`, fullName, sex: 'F', birthDate: '1990-01-01', phone: '', address: '', service: 'generalMedicine',
  status: 'active', insurer: '', emergencyContact: '', registeredAt: '2026-01-01', lastVisit: null, ...extra,
});
const all = [mk('1', 'Amani Alpha'), mk('2', 'Amina Bravo'), mk('3', 'Neema Charlie', { status: 'inactive' }), mk('4', 'Alpha Amani Junior')];

describe('noms semblables à l\'encodage', () => {
  it('retrouve malgré casse, accents, ordre des mots et saisie partielle', () => {
    expect(findNameMatches('AMÁNI alpha', all).map((p) => p.id)).toEqual(['1', '4']);
    expect(findNameMatches('alpha ama', all).map((p) => p.id)).toContain('1');
    expect(findNameMatches('ami', all).map((p) => p.id)).toEqual(['2']);
  });
  it('met le nom identique en premier, ignore inactifs, soi-même et saisies trop courtes', () => {
    expect(findNameMatches('amani alpha', all)[0]?.id).toBe('1');
    expect(findNameMatches('neema', all)).toEqual([]);
    expect(findNameMatches('amani alpha', all, '1').map((p) => p.id)).toEqual(['4']);
    expect(findNameMatches('am', all)).toEqual([]);
  });
  it('findDuplicatesOf signale aussi les noms semblables', () => {
    const found = findDuplicatesOf({ fullName: 'Amani Alpha', phone: '', fileNumber: '' }, all);
    expect(found[0]).toMatchObject({ reason: 'name' });
  });
});
