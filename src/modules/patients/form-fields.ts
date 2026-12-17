import { createElement } from 'react';
import { useTranslation } from 'react-i18next';
import { SERVICE_KEYS } from '../_shared/demo-people';
import { referenceFromApi } from '../_shared/reference-data';
import type { FieldDef } from '../_shared/dynamic-form';
import { usePatientCategories } from './category-data';
import { FILE_NUMBER_PATTERN } from './duplicates';
import { NameSuggestions } from './NameSuggestions';

/** Champs administratifs d'un patient, communs à la création et à la modification (aucune donnée clinique). */
export function usePatientFields(selfId?: string): FieldDef[] {
  const { t } = useTranslation('patients');
  const categories = usePatientCategories();
  const serviceOptions = SERVICE_KEYS.map((key) => ({ value: key, label: t(`services.${key}`) }));
  return [
    { name: 'fullName', label: t('fields.fullName'), type: 'text', required: true, span: 2, below: (value) => createElement(NameSuggestions, { value, selfId }) },
    { name: 'sex', label: t('fields.sex'), type: 'select', required: true, options: [{ value: 'F', label: t('sex.F') }, { value: 'M', label: t('sex.M') }] },
    { name: 'birthDate', label: t('fields.birthDate'), type: 'date', required: true },
    { name: 'phone', label: t('fields.phone'), type: 'tel' },
    { name: 'email', label: t('fields.email'), type: 'email', hint: t('fields.emailHint') },
    { name: 'birthWeightKg', label: t('fields.birthWeight'), type: 'number', hint: t('fields.birthWeightHint') },
    { name: 'categoryId', label: t('fields.category'), type: 'select', required: true, options: categories.active.map((c) => ({ value: c.id, label: c.label })), hint: t('fields.categoryHint') },
    { name: 'fileNumber', label: t('fields.fileNumber'), type: 'text', hint: t('fields.fileNumberHint'), pattern: FILE_NUMBER_PATTERN, patternMessage: 'validation.fileNumber' },
    // Le serveur ne gère pas encore de service de rattachement : en production, ce champ fictif n'est pas proposé.
    ...(referenceFromApi() ? [] : [{ name: 'service', label: t('fields.service'), type: 'select' as const, options: serviceOptions }]),
    { name: 'address', label: t('fields.address'), type: 'text', span: 2 },
    { name: 'insurer', label: t('fields.insurer'), type: 'text' },
    { name: 'emergencyContact', label: t('fields.emergencyContact'), type: 'text' },
  ];
}
