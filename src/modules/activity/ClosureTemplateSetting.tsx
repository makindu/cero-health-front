import { ArrowDown, ArrowUp, RotateCcw, Save } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { Input } from '@/components/forms/controls';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SECTION_IDS } from './closure-sections';
import { readClosureTemplate, resetClosureTemplate, saveClosureTemplate, TITLE_MAX, type ClosureTemplate } from './closure-template';

/**
 * Présentation de la clôture mensuelle propre à l'entreprise : parties affichées, ordre, titres. Ne touche jamais aux chiffres déjà figés.
 * Les parties ajoutées par une mise à jour arrivent à la fin, masquées, jusqu'à ce que l'entreprise les affiche.
 */
export function ClosureTemplateSetting() {
  const { t } = useTranslation('activity');
  const toast = useToast();
  const [saved, setSaved] = useState<ClosureTemplate>(() => readClosureTemplate(SECTION_IDS));
  const [draft, setDraft] = useState<ClosureTemplate>(saved);
  const patch = (id: string, change: { enabled?: boolean; title?: string }): void => setDraft((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...change } : s)) }));
  const move = (index: number, by: -1 | 1): void => setDraft((d) => {
    const next = [...d.sections]; const target = index + by;
    if (target < 0 || target >= next.length) return d;
    [next[index], next[target]] = [next[target]!, next[index]!];
    return { ...d, sections: next };
  });
  const clean = (d: ClosureTemplate): ClosureTemplate => ({ ...d, sections: d.sections.map((s) => ({ id: s.id, enabled: s.enabled, ...(s.title?.trim() ? { title: s.title.trim() } : {}) })) });
  const dirty = JSON.stringify(clean(draft)) !== JSON.stringify(clean(saved));
  const save = (): void => { const c = clean(draft); saveClosureTemplate(c); setSaved(c); setDraft(c); toast({ tone: 'success', title: t('closures.template.saved') }); };
  const reset = (): void => { resetClosureTemplate(); const d = readClosureTemplate(SECTION_IDS); setSaved(d); setDraft(d); toast({ tone: 'success', title: t('closures.template.resetDone') }); };
  return (
    <Card title={t('closures.template.title')} description={t('closures.template.description')}
      actions={<><Button size="sm" variant="outline" leftIcon={<RotateCcw className="size-4" />} onClick={reset}>{t('closures.template.reset')}</Button><Button size="sm" leftIcon={<Save className="size-4" />} disabled={!dirty} onClick={save}>{t('closures.template.save')}</Button></>}>
      <ul className="divide-y divide-border">
        {draft.sections.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
            <label className="flex min-w-48 items-center gap-2 text-sm">
              <input type="checkbox" checked={s.enabled} onChange={(e) => patch(s.id, { enabled: e.target.checked })} />
              <span>{t('closures.template.show')} — {t(`closures.sections.${s.id}`, { defaultValue: s.id })}</span>
            </label>
            {s.isNew && <span className="text-xs text-muted-foreground">{t('closures.template.newSection')}</span>}
            <div className="min-w-56 flex-1">
              <Input aria-label={t('closures.template.titleField')} placeholder={t('closures.template.titleField')} maxLength={TITLE_MAX} value={s.title ?? ''} onChange={(e) => patch(s.id, { title: e.target.value })} />
            </div>
            <Button size="sm" variant="outline" aria-label={t('closures.template.up')} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></Button>
            <Button size="sm" variant="outline" aria-label={t('closures.template.down')} disabled={i === draft.sections.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
