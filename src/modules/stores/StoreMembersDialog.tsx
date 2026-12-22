import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Autocomplete } from '@/components/forms/autocomplete';
import { Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/ui/badge';
import { STORE_RIGHTS, type StoreGrant, type StoreMember } from './store-rules';
import { stores, type StaffChoice, type StoreOverview } from './store-service';
import { useStaff, useStoreMembers, useStoreMutation } from './use-stores';

/** Droits cochables : « Tout » exclut les autres ; la liste suit STORE_RIGHTS. */
function RightsPicker({ value, onChange, idPrefix }: { value: StoreGrant[]; onChange: (next: StoreGrant[]) => void; idPrefix: string }) {
  const { t } = useTranslation('stores');
  const all = value.includes('all');
  const toggle = (r: StoreGrant): void => {
    if (r === 'all') return onChange(all ? [] : ['all']);
    onChange(value.includes(r) ? value.filter((x) => x !== r) : [...value.filter((x) => x !== 'all'), r]);
  };
  return (
    <fieldset className="grid gap-1.5 sm:grid-cols-2">
      <label className="flex items-start gap-2 text-sm font-medium sm:col-span-2"><input type="checkbox" className="mt-1" id={`${idPrefix}-all`} checked={all} onChange={() => toggle('all')} />{t('members.right.all')}<span className="font-normal text-muted-foreground"> — {t('members.rightHint.all')}</span></label>
      {STORE_RIGHTS.map((r) => (
        <label key={r} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" id={`${idPrefix}-${r}`} checked={all || value.includes(r)} disabled={all} onChange={() => toggle(r)} /><span>{t(`members.right.${r}`)}<span className="block text-xs text-muted-foreground">{t(`members.rightHint.${r}`)}</span></span></label>
      ))}
    </fieldset>
  );
}

export function StoreMembersDialog({ store, onClose }: { store: StoreOverview; onClose: () => void }) {
  const { t } = useTranslation('stores');
  const staff = useStaff();
  const all = useStoreMembers();
  const members = useMemo(() => (all.data ?? []).filter((m) => m.storeId === store.store.id), [all.data, store.store.id]);
  const [staffId, setStaffId] = useState('');
  const [rights, setRights] = useState<StoreGrant[]>([]);
  const save = useStoreMutation(stores.saveMember, { successTitle: t('done.memberSave'), onDone: () => { setStaffId(''); setRights([]); } });
  const remove = useStoreMutation(stores.removeMember, { successTitle: t('done.memberRemove') });
  const roleLabel = (role: string): string => t(`members.roles.${role}`, { defaultValue: role });
  const [roleFilter, setRoleFilter] = useState('');
  const roles = [...new Set((staff.data ?? []).map((p) => p.role))];
  const people = (staff.data ?? []).filter((p) => !members.some((m) => m.staffId === p.id) && (roleFilter === '' || p.role === roleFilter));
  const edit = (m: StoreMember): void => { setStaffId(m.staffId); setRights(m.rights); };
  const editing = members.some((m) => m.staffId === staffId);
  const picked = (staff.data ?? []).find((p) => p.id === staffId);
  return (
    <Dialog open onClose={onClose} wide title={t('members.title', { store: store.store.name })} description={t('members.intro')} footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      <div className="space-y-4 text-sm">
        {members.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-muted-foreground">{t('members.empty')}</p> : (
          <ul className="divide-y rounded-lg border">
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="font-medium">{m.name} <span className="font-normal text-muted-foreground">· {roleLabel(m.role)}</span> {m.chief && <StatusBadge tone="info">{t('members.chief')}</StatusBadge>}</p>
                  <p className="text-xs text-muted-foreground">{m.rights.includes('all') ? t('members.right.all') : m.rights.map((r) => t(`members.right.${r}`)).join(', ')}</p>
                </div>
                {!m.chief && (
                  <span className="inline-flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => edit(m)}>{t('common.edit')}</Button>
                    <Button size="sm" variant="ghost" aria-label={t('members.remove')} leftIcon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => remove.mutate(m.id)}>{t('members.remove')}</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-3 rounded-lg border p-3">
          <p className="font-medium">{editing ? t('members.editing', { name: picked?.name ?? '' }) : t('members.add')}</p>
          {editing ? null : (
            <FormField label={t('members.role')}>
              {(c) => (
                <Select {...c} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                  <option value="">{t('members.allRoles')}</option>
                  {roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
                </Select>
              )}
            </FormField>
          )}
          {editing ? null : (
            <FormField label={t('members.person')}>
              {(c) => (
                <Autocomplete<StaffChoice> {...c} items={people} value={staffId} onChange={(k) => setStaffId(k)} getKey={(p) => p.id} getLabel={(p) => p.name}
                  getSearch={(p) => `${p.name} ${roleLabel(p.role)}`} renderOption={(p) => <span>{p.name} <span className="text-muted-foreground">· {roleLabel(p.role)}</span></span>}
                  emptyText={t('members.noPerson')} placeholder={t('members.personPlaceholder')} maxResults={12} />
              )}
            </FormField>
          )}
          <RightsPicker value={rights} onChange={setRights} idPrefix={`m-${store.store.id}`} />
          <div className="flex justify-end gap-2">
            {(staffId !== '' || rights.length > 0) && <Button variant="ghost" onClick={() => { setStaffId(''); setRights([]); }}>{t('common.cancel')}</Button>}
            <Button loading={save.isPending} disabled={staffId === '' || rights.length === 0} onClick={() => save.mutate({ storeId: store.store.id, staffId, rights })}>{editing ? t('common.save') : t('members.addAction')}</Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
