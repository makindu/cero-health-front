import type { ReactNode } from 'react';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { STRUCTURE_EDITABLE } from './use-structure';

/**
 * Contenu réservé à qui peut modifier la structure ET seulement là où elle se modifie dans HEALTH (démo locale).
 * Connecté, la structure se configure dans CERO ID CORE : HEALTH la consulte seulement.
 */
export function CanEditStructure({ children }: { children: ReactNode }) {
  if (!STRUCTURE_EDITABLE) return null;
  return <Can permission={P.administration.manageStructure}>{children}</Can>;
}
