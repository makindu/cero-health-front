import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { DataTable, type Column } from '@/components/tables/data-table';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ActionDialog } from '../finance/ActionDialog';
import type { Supplier } from './store-rules';
import { storesSource as stores } from './stores-source';
import { useStoreMutation, useSuppliers } from './use-stores';

/** Fournisseurs de la démo. En mode connecté, ce sont ceux d'UZISHA : ils ne sont jamais recopiés dans HEALTH. */
export function SuppliersAdmin() {
  const { t } = useTranslation('stores');
  const list = useSuppliers();
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const toggle = useStoreMutation((s: Supplier) => stores.setSupplierActive(s.id, !s.active), { successTitle: t('done.supplierActive') });
  const columns: Column<Supplier>[] = [
    { id: 'name', header: t('suppliers.name'), primary: true, cell: (s) => <span className="font-medium">{s.name}</span> },
    { id: 'phone', header: t('suppliers.phone'), cell: (s) => s.phone ?? '—' },
    { id: 'note', header: t('suppliers.note'), cell: (s) => s.note ?? '—' },
    { id: 'active', header: t('transfer.statusLabel'), cell: (s) => <StatusBadge tone={s.active ? 'success' : 'neutral'}>{s.active ? t('admin.active') : t('admin.inactive')}</StatusBadge> },
    {
      id: 'actions', header: '', className: 'text-end',
      cell: (s) => (
        <span className="inline-flex gap-1">
          <Button size="sm" variant="outline" leftIcon={<Pencil className="size-4" />} onClick={() => setEditing(s)}>{t('common.edit')}</Button>
          <Button size="sm" variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate(s)}>{s.active ? t('admin.deactivate') : t('admin.activate')}</Button>
        </span>
      ),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t('suppliers.intro')}</p>
        <Button leftIcon={<Plus className="size-4" />} onClick={() => setEditing('new')}>{t('suppliers.new')}</Button>
      </div>
      <Card><DataTable caption={t('tabs.suppliers')} columns={columns} rows={list.data ?? []} getRowId={(s) => s.id} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle={t('suppliers.empty')} /></Card>
      {editing && <SupplierForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SupplierForm({ initial, onClose }: { initial: Supplier | null; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const [name, setName] = useState(initial?.name ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const save = useStoreMutation(stores.saveSupplier, { successTitle: t('done.supplierSave'), onDone: onClose });
  return (
    <ActionDialog open onClose={onClose} title={initial ? t('suppliers.editTitle') : t('suppliers.new')} submitLabel={t('common.save')} pending={save.isPending} canSubmit={name.trim() !== ''}
      onSubmit={() => save.mutate({ ...(initial ? { id: initial.id } : {}), name, phone, note })}>
      <FormField label={t('suppliers.name')} required>{(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} />}</FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('suppliers.phone')}>{(c) => <Input {...c} value={phone} onChange={(e) => setPhone(e.target.value)} />}</FormField>
        <FormField label={t('suppliers.note')}>{(c) => <Input {...c} value={note} onChange={(e) => setNote(e.target.value)} />}</FormField>
      </div>
    </ActionDialog>
  );
}
