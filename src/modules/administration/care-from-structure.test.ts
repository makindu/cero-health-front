import { describe, expect, it } from 'vitest';
import { proposeFromStructure, type StructureUnitRow } from './care-from-structure';

const unit = (id: string, name: string, code: string, extra: Partial<StructureUnitRow> = {}): StructureUnitRow => ({ id, name, code, active: true, path: [name], ...extra });

describe('proposeFromStructure', () => {
  it('propose chaque unité active non rattachée, dans l\'ordre, avec un code unique', () => {
    const out = proposeFromStructure(
      [unit('1', 'Direction', 'DIR'), unit('2', 'Orthopédie', 'ORT'), unit('3', 'Ancienne', 'OLD', { active: false }), unit('4', 'Appareils', '')],
      [{ id: 'c1', name: 'Autre', code: 'ORT' }],
      [{ id: 'c1', unitId: '99' }],
    );
    expect(out.map((c) => c.unitId)).toEqual(['1', '2', '4']);
    expect(out.every((c) => c.action === 'create')).toBe(true);
    // « ORT » est déjà pris par un service existant : le code proposé est suffixé
    expect(out[1]!.careCode).toBe('ORT-2');
    expect(out[2]!.careCode).toBe('Appareils');
  });

  it('ne propose plus une unité déjà rattachée', () => {
    const out = proposeFromStructure([unit('1', 'Direction', 'DIR'), unit('2', 'Orthopédie', 'ORT')], [{ id: 'c1', name: 'Orthopédie', code: 'ORT' }], [{ id: 'c1', unitId: '2' }]);
    expect(out.map((c) => c.unitId)).toEqual(['1']);
  });

  it('rattache seulement un service existant de même code ou de même nom, sans créer de doublon', () => {
    const out = proposeFromStructure(
      [unit('1', 'Orthopédie', 'ORT'), unit('2', 'Laboratoire', 'XX'), unit('3', 'Radio', 'RAD')],
      [{ id: 'c1', name: 'Ortho', code: 'ort' }, { id: 'c2', name: 'LABORATOIRE', code: 'LAB' }],
      [],
    );
    expect(out[0]).toMatchObject({ action: 'link', careUnitId: 'c1' });
    expect(out[1]).toMatchObject({ action: 'link', careUnitId: 'c2' });
    expect(out[2]).toMatchObject({ action: 'create', careCode: 'RAD' });
  });

  it('un même service existant ne sert qu\'à une seule unité', () => {
    const out = proposeFromStructure([unit('1', 'Pharmacie', 'P1'), unit('2', 'Pharmacie', 'P2')], [{ id: 'c1', name: 'Pharmacie', code: 'PH' }], []);
    expect(out.map((c) => c.action)).toEqual(['link', 'create']);
  });

  it('une correspondance ambiguë n\'est pas devinée : on crée', () => {
    const out = proposeFromStructure([unit('1', 'Soins', '')], [{ id: 'c1', name: 'Soins', code: 'A' }, { id: 'c2', name: 'soins', code: 'B' }], []);
    expect(out[0]).toMatchObject({ action: 'create' });
  });
});
