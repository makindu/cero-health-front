import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable, type Column } from '@/components/tables/data-table';
import { Can } from '@/core/permissions/PermissionsProvider';
import { PERMISSIONS as P } from '@/core/permissions/permissions';
import { ActionDialog } from '../finance/ActionDialog';
import { stores, type StoreOverview } from './store-service';
import { useStoreMutation } from './use-stores';

export function StoresAdmin({ overview }: { overview: StoreOverview[] }) {
  const { t } = useTranslation('stores');
  const [editing, setEditing] = useState<StoreOverview | 'new' | null>(null);
  const toggle = useStoreMutation((o: StoreOverview) => stores.setActive(o.store.id, !o.store.active), { successTitle: t('done.storeActive') });
  const columns: Column<StoreOverview>[] = [
    { id: 'name', header: t('admin.name'), primary: true, cell: (o) => <span className="font-medium">{o.store.name}</span> },
    { id: 'code', header: t('admin.code'), cell: (o) => o.store.code },
    { id: 'kind', header: t('admin.kind'), cell: (o) => t(`admin.kinds.${o.store.kind}`) },
    { id: 'chief', header: t('admin.chief'), cell: (o) => o.store.chiefName ?? '—' },
    { id: 'refs', header: t('admin.references'), className: 'text-end tabular-nums', cell: (o) => o.references },
    { id: 'active', header: t('transfer.statusLabel'), cell: (o) => <StatusBadge tone={o.store.active ? 'success' : 'neutral'}>{o.store.active ? t('admin.active') : t('admin.inactive')}</StatusBadge> },
    {
      id: 'actions', header: '', className: 'text-end',
      cell: (o) => o.store.system ? <span className="text-xs text-muted-foreground">{t('admin.system')}</span> : (
        <Can permission={P.stores.manage}>
          <span className="inline-flex gap-1">
            <Button size="sm" variant="outline" leftIcon={<Pencil className="size-4" />} onClick={() => setEditing(o)}>{t('common.edit')}</Button>
            <Button size="sm" variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate(o)}>{o.store.active ? t('admin.deactivate') : t('admin.activate')}</Button>
          </span>
        </Can>
      ),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t('admin.intro')}</p>
        <Can permission={P.stores.manage}><Button leftIcon={<Plus className="size-4" />} onClick={() => setEditing('new')}>{t('admin.new')}</Button></Can>
      </div>
      <Card><DataTable caption={t('tabs.stores')} columns={columns} rows={overview} getRowId={(o) => o.store.id} emptyTitle={t('admin.empty')} /></Card>
      {editing && <StoreForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function StoreForm({ initial, onClose }: { initial: StoreOverview | null; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [name, setName] = useState(initial?.store.name ?? '');
  const [code, setCode] = useState(initial?.store.code ?? '');
  const [description, setDescription] = useState(initial?.store.description ?? '');
  const [chief, setChief] = useState(initial?.store.chiefName ?? '');
  const save = useStoreMutation(stores.saveStore, { successTitle: t('done.storeSave'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={initial ? t('admin.editTitle') : t('admin.new')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={name.trim() !== '' && code.trim() !== ''}
      onSubmit={() => save.mutate({ ...(initial ? { id: initial.store.id } : {}), name, code, description, chiefName: chief })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('admin.name')} required>{(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} />}</FormField>
        <FormField label={t('admin.code')} required>{(c) => <Input {...c} value={code} onChange={(e) => setCode(e.target.value)} />}</FormField>
      </div>
      <FormField label={t('admin.chief')}>{(c) => <Input {...c} value={chief} onChange={(e) => setChief(e.target.value)} />}</FormField>
      <FormField label={t('admin.description')}>{(c) => <Input {...c} value={description} onChange={(e) => setDescription(e.target.value)} />}</FormField>
    </ActionDialog>
  );
}
