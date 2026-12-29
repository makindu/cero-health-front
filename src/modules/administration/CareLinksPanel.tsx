import { Link2, ListPlus } from 'lucide-react';
import { Component, useMemo, useState, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/forms/controls';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { ActionDialog } from '../finance/ActionDialog';
import { referenceFromApi } from '../_shared/reference-data';
import { suggestLinks, linkedUnitId, type CareLinkChange } from '../structure/care-links';
import { careLinks } from '../structure/care-links-store';
import { treeRows } from '../structure/org-rules';
import { useAllCareServices, useCareLinks } from '../structure/use-care-links';
import { useOrgMutation, useOrgSnapshot } from '../structure/use-structure';
import { CareFromStructureDialog, useStructureCandidates } from './CareFromStructureDialog';
import type { HospitalService } from './data';

const nameOf = (s: HospitalService, fallback: string): string => s.name || fallback;

/** Unité de la structure rattachée à un service de soins (colonne de l'onglet Services). */
export function LinkedUnitCell({ service }: { service: HospitalService }) {
  const { t } = useTranslation('administration');
  const links = useCareLinks();
  const org = useOrgSnapshot();
  const unitId = linkedUnitId(links.data ?? [], service.id);
  const unit = org.data?.units.find((u) => u.id === unitId);
  return unit ? <span>{unit.name}</span> : <span className="text-warning-ink">{t('careLinks.none')}</span>;
}

/** Garde d'affichage : une erreur du bandeau ou de ses fenêtres s'affiche (message technique) au lieu de faire disparaître le bandeau en silence. */
class BannerGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error): { error: Error } { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error('CareLinksBanner', error, info.componentStack); }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mb-3 rounded-md border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
        <p className="font-medium">Erreur d’affichage du bandeau des services.</p>
        <p className="mt-1 break-words font-mono text-xs">{this.state.error.message}</p>
      </div>
    );
  }
}

/** Message et boutons de rattachement, sur la MÊME ligne que « Nouveau service » (actions de l'en-tête de l'onglet Services). */
export function CareLinksActions() {
  return <BannerGuard><CareLinksActionsContent /></BannerGuard>;
}

function CareLinksActionsContent() {
  const { t } = useTranslation('administration');
  const services = useAllCareServices();
  const links = useCareLinks();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const { candidates } = useStructureCandidates();
  const missing = (services.data ?? []).filter((s) => s.status === 'active' && !linkedUnitId(links.data ?? [], s.id)).length;
  if (services.isPending || links.isPending) return null;
  // Une seule ligne : services à rattacher, sinon unités sans service, sinon tout est en ordre.
  const message = missing > 0 ? t('careLinks.bannerMissing', { count: missing }) : referenceFromApi() && candidates.length > 0 ? t('careLinks.fromStructure.banner', { count: candidates.length }) : t('careLinks.bannerOk');
  return (
    <>
      <span className="me-auto min-w-0 text-sm font-medium" title={t('careLinks.bannerHint')}>{message}</span>
      {referenceFromApi() && (
        <Can permission={PERMISSIONS.administration.manageServices}>
          <Button variant={candidates.length > 0 ? undefined : 'outline'} leftIcon={<ListPlus className="size-4" />} onClick={() => setCreating(true)}>{t('careLinks.fromStructure.button')}</Button>
        </Can>
      )}
      <Can permission={PERMISSIONS.administration.manageServices}>
        <Button variant="outline" leftIcon={<Link2 className="size-4" />} onClick={() => setOpen(true)}>{missing > 0 ? t('careLinks.reconcile') : t('careLinks.manage')}</Button>
      </Can>
      {open && <ReconcileDialog onClose={() => setOpen(false)} />}
      {creating && <CareFromStructureDialog onClose={() => setCreating(false)} />}
    </>
  );
}

/** Rapprochement guidé : chaque service reçoit une unité (proposée automatiquement si elle est évidente), l'administrateur confirme ou corrige. */
function ReconcileDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('administration');
  const services = useAllCareServices().data ?? [];
  const links = useCareLinks().data ?? [];
  const org = useOrgSnapshot().data;
  const units = useMemo(() => (org ? treeRows(org.units).filter((r) => r.unit.active) : []), [org]);
  const lite = useMemo(() => services.map((s) => ({ id: s.id, name: nameOf(s, t(`serviceNames.${s.key}`)), code: s.code ?? '' })), [services, t]);
  const suggestions = useMemo(() => suggestLinks(lite, units.map((r) => ({ id: r.unit.id, name: r.unit.name, code: r.unit.code, active: true })), links), [lite, units, links]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const valueOf = (id: string): string => picked[id] ?? linkedUnitId(links, id) ?? suggestions.find((s) => s.careUnitId === id)?.unitId ?? '';
  const changes: CareLinkChange[] = lite.map((s) => ({ careUnitId: s.id, unitId: valueOf(s.id) || null })).filter((c) => c.unitId !== linkedUnitId(links, c.careUnitId));
  const used = lite.map((s) => valueOf(s.id)).filter(Boolean);
  const duplicate = new Set(used).size !== used.length;
  const run = useOrgMutation(() => careLinks.save(changes, lite), { successTitle: t('careLinks.done'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} wide title={t('careLinks.dialogTitle')} description={t('careLinks.dialogHint')} submitLabel={t('careLinks.save')}
      pending={run.isPending} canSubmit={changes.length > 0 && !duplicate} dirty={Object.keys(picked).length > 0} onSubmit={() => run.mutate(undefined)}>
      <ul className="space-y-3">
        {lite.map((s) => {
          const suggestion = suggestions.find((x) => x.careUnitId === s.id);
          const current = valueOf(s.id);
          return (
            <li key={s.id} className="grid gap-1 sm:grid-cols-[1fr_1.4fr] sm:items-center sm:gap-3">
              <span className="text-sm font-medium">{s.name}</span>
              <div>
                <Select aria-label={s.name} value={current} onChange={(e) => setPicked((p) => ({ ...p, [s.id]: e.target.value }))}>
                  <option value="">{t('careLinks.noUnit')}</option>
                  {units.map((r) => <option key={r.unit.id} value={r.unit.id}>{r.path.join(' › ')}</option>)}
                </Select>
                {suggestion && picked[s.id] === undefined && !linkedUnitId(links, s.id) && <p className="mt-1 text-xs text-muted-foreground">{t(suggestion.reason === 'code' ? 'careLinks.byCode' : 'careLinks.byName')}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {duplicate && <p role="alert" className="text-sm font-medium text-danger-ink">{t('careLinks.duplicate')}</p>}
    </ActionDialog>
  );
}
