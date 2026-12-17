import { describe, expect, it } from 'vitest';
import type { Patient } from './data';
import { applyPatientUpdate, buildPatient } from './local-rules';

const NOW = new Date(2026, 10, 14, 10, 0, 0);
const base: Patient = {
  id: 'P-1', fileNumber: 'DOS-0001', fullName: 'Amani Alpha', sex: 'F', birthDate: '1990-01-01', phone: '', address: '',
  service: 'generalMedicine', status: 'active', insurer: '', emergencyContact: '', registeredAt: '2026-01-01', lastVisit: null,
};
const input = { fullName: 'AMANI  alpha', sex: 'F', birthDate: '1990-01-01' };

describe('patients — un patient ne s\'encode pas deux fois', () => {
  it('refuse le même nom (casse, espaces, accents ignorés) + date de naissance + sexe', () => {
    expect(() => buildPatient(input, [base], NOW, 'P-2')).toThrow(/patientAlreadyRegistered/);
    expect(() => buildPatient({ ...input, fullName: 'Amáni Alpha' }, [base], NOW, 'P-2')).toThrow(/patientAlreadyRegistered/);
  });

  it('accepte un homonyme de date de naissance ou de sexe différent', () => {
    expect(buildPatient({ ...input, birthDate: '1991-01-01' }, [base], NOW, 'P-2').id).toBe('P-2');
    expect(buildPatient({ ...input, sex: 'M' }, [base], NOW, 'P-3').id).toBe('P-3');
  });

  it('une modification qui ne change pas l\'identité n\'est jamais bloquée', () => {
    const twin = { ...base, id: 'P-9', fileNumber: 'DOS-0009' };
    const updated = applyPatientUpdate(base, { fullName: 'Amani Alpha', sex: 'F', birthDate: '1990-01-01', phone: '0990000000' }, [base, twin], NOW);
    expect(updated.phone).toBe('0990000000');
  });
});
