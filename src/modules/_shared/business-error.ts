import type { TFunction } from 'i18next';
import { ApiError, type ApiErrorKind } from '@/core/api/types';

type Params = Record<string, string | number>;

/**
 * Refus d'une règle métier locale (patient introuvable, créneau pris, transition interdite…).
 * `message` est une CLÉ de traduction (espace « common », section « business ») : l'interface affiche le texte traduit.
 */
export class BusinessRuleError extends ApiError {
  readonly params: Params;
  constructor(key: string, params: Params = {}, kind: ApiErrorKind = 'validation') {
    super(kind, key, { source: 'health', status: kind === 'conflict' ? 409 : 422, code: 'business_rule' });
    this.name = 'BusinessRuleError';
    this.params = params;
  }
}

/** Texte à montrer à l'utilisateur pour un refus métier ou de permission locale ; null pour toute autre erreur. */
export function describeBusinessError(t: TFunction, error: unknown): string | null {
  if (error instanceof BusinessRuleError) return t(`business.${error.message}`, error.params);
  if (error instanceof ApiError && error.code === 'local_forbidden') return error.message;
  if (error instanceof ApiError && error.code === 'local_unsupported') return error.message;
  // Contrôle fait par l'écran avant l'envoi (ex. « Choisissez un médecin dans la liste. ») : le message est déjà rédigé pour l'utilisateur.
  if (error instanceof ApiError && error.code === 'invalid_input' && error.message.trim() !== '') return error.message;
  // Panne ou refus technique : on dit la vraie cause plutôt que « vérifiez les informations ».
  if (error instanceof ApiError) {
    switch (error.kind) {
      case 'network': return t('module.errNetwork');
      case 'timeout': return t('module.errTimeout');
      case 'server': return t('module.errServer');
      case 'rate_limited': return t('module.errRateLimited');
      // Séparation des tâches : on ne vérifie ni n'approuve sa propre demande (refus 403 qui n'est pas un manque de permission).
      case 'forbidden': return error.code === 'health.supply.self_validation' ? t('module.errSelfValidation') : t('module.errForbidden');
      default: {
        // Refus de validation du serveur (ex. « Un service porte déjà ce nom. ») : on montre sa raison, pas un message vague.
        const first = Object.values(error.fieldErrors ?? {}).flat().find((m) => typeof m === 'string' && m.trim() !== '');
        if (first) return first;
        // Refus métier du serveur sans erreur par champ (ex. « La diastolique doit être inférieure à la systolique. ») :
        // les codes `health.*` portent un message déjà rédigé pour l'utilisateur.
        if (typeof error.code === 'string' && error.code.startsWith('health.') && error.message.trim() !== '') return error.message;
        return null;
      }
    }
  }
  return null;
}
