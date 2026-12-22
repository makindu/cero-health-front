import { usePermissions } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { TreasuryCard } from '../treasury/TreasuryCard';

/** Carte de trésorerie : la vue complète (finance) n'est montrée qu'à qui gère la trésorerie. */
export default function TreasuryWidget() {
  const { can } = usePermissions();
  return <TreasuryCard finance={can(PERMISSIONS.treasury.manage)} />;
}
