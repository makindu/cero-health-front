import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { ErrorState } from '@/components/feedback/error-state';
import { ApiError } from '@/core/api';
import { NAV_ITEMS } from '@/core/navigation/nav-config';
import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';

/**
 * Page d'accueil « / » : le tableau de bord pour ceux qui y ont droit ; sinon l'utilisateur est envoyé vers la première
 * page de son menu à laquelle il a accès (au lieu d'un « Accès refusé » sur une page qu'il ne voit même pas dans le menu).
 * Confort d'interface uniquement : l'API revérifie toujours les droits.
 */
export function HomeRoute({ children }: { children: ReactNode }) {
  const { can } = usePermissions();
  if (can(PERMISSIONS.dashboard.view)) return <>{children}</>;
  const first = NAV_ITEMS.find((item) => item.path !== '/' && can(item.permission));
  if (first) return <Navigate to={first.path} replace />;
  return <ErrorState error={new ApiError('forbidden', 'forbidden', { source: 'health' })} />;
}
