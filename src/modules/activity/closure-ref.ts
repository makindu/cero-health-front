import { defineCollection } from '@/core/local/unit-of-work';

/**
 * Une partie figée d'une clôture : son identifiant, la VERSION de sa forme, et ses chiffres tels qu'ils étaient à la clôture.
 * Une clôture ne contient que les parties qui existaient quand elle a été faite : une partie ajoutée plus tard n'y apparaît pas
 * (et ne casse rien) ; une partie retirée ou inconnue est simplement ignorée à l'affichage. Les chiffres enregistrés ne sont jamais réécrits.
 */
export interface SectionData { v: number; data: unknown }

/** Clôture d'un mois (AAAA-MM) : photographie FIGÉE, jamais recalculée ni modifiée. `schema` : version de ce format d'enregistrement. */
export interface MonthClosure {
  id: string;
  month: string;
  closedAt: string;
  closedBy: string;
  closedById: string;
  note?: string;
  schema: number;
  sections: Record<string, SectionData>;
}

export const CLOSURE_SCHEMA = 2;

/** Enregistrements des clôtures : relus tels quels (jamais réécrits) ; `closure-normalize.ts` les met au format courant à la lecture. */
export const closuresRef = defineCollection<Record<string, unknown> & { id: string }>('health-month-closures-local');
