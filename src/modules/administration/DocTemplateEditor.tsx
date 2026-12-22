import { AlignCenter, AlignLeft, AlignRight, Bold, ImageIcon, Minus, Plus, RotateCcw, Save, Trash2, Type } from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/feedback/toast';
import { Input, Select } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { readLocalProfile } from './facility-api';
import { legalLines } from './facility-letterhead';
import {
  contentMm, DEFAULT_TEMPLATE, elText, heightLimits, MAX_ELS, MAX_TEXT, readTemplate, saveTemplate, SIZE_PT,
  type Align, type CanvasEl, type DocTemplate, type ElKind, type Section, type Size, type Target, type Zone,
} from './doc-template';

/** 1 mm CSS en pixels : sert à convertir un déplacement de souris en millimètres, quel que soit le zoom de la page. */
const PX_PER_MM = 96 / 25.4;
const PALETTE: readonly { kind: ElKind; icon: typeof Type; w: number }[] = [
  { kind: 'name', icon: Type, w: 0.7 }, { kind: 'address', icon: Type, w: 0.7 }, { kind: 'contacts', icon: Type, w: 0.7 }, { kind: 'legal', icon: Type, w: 0.7 },
  { kind: 'text', icon: Type, w: 0.5 }, { kind: 'logo', icon: ImageIcon, w: 0.2 }, { kind: 'rule', icon: Minus, w: 1 }, { kind: 'page', icon: Type, w: 0.3 },
];
const SINGLE: readonly ElKind[] = ['name', 'address', 'contacts', 'legal', 'logo', 'page'];
const cssPx = (s: Size): number => Math.round(SIZE_PT[s] * (96 / 72) * 10) / 10;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

type Gesture = { id: string; section: Section; mode: 'move' | 'resize'; startX: number; startY: number; x: number; y: number; w: number };

/**
 * Éditeur des modèles d'en-tête et de pied de page : l'aperçu EST l'éditeur. On dépose les éléments depuis la palette, on les déplace à la souris,
 * on les élargit par la poignée de droite ; les valeurs sont celles de la fiche de l'établissement. Démo hors ligne : enregistré sur l'appareil.
 */
export function DocTemplateEditor() {
  const { t } = useTranslation('administration');
  const toast = useToast();
  const [tpl, setTpl] = useState<DocTemplate>(readTemplate);
  const [target, setTarget] = useState<Target>('a4');
  const [selected, setSelected] = useState<{ section: Section; id: string } | null>(null);
  const [active, setActive] = useState<Section>('header');
  const [dirty, setDirty] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const profile = readLocalProfile();
  const legal = useMemo(() => legalLines(profile), [profile]);
  const T = target === 'a4' ? tpl.a4 : tpl.pos;
  const cw = contentMm(target, tpl);

  const change = (fn: (d: DocTemplate) => void): void => {
    setTpl((cur) => { const next = JSON.parse(JSON.stringify(cur)) as DocTemplate; fn(next); return next; });
    setDirty(true);
  };
  const zoneOf = (d: DocTemplate, section: Section): Zone => (target === 'a4' ? d.a4 : d.pos)[section];
  const patch = (section: Section, id: string, p: Partial<CanvasEl>): void => change((d) => { const e = zoneOf(d, section).els.find((x) => x.id === id); if (e) Object.assign(e, p); });
  const remove = (section: Section, id: string): void => { change((d) => { const z = zoneOf(d, section); z.els = z.els.filter((x) => x.id !== id); }); setSelected(null); };
  const sel = selected ? T[selected.section].els.find((x) => x.id === selected.id) : undefined;

  const add = (section: Section, kind: ElKind, x: number, y: number): void => {
    const def = PALETTE.find((p) => p.kind === kind)!;
    const z = T[section];
    if (z.els.length >= MAX_ELS || (SINGLE.includes(kind) && z.els.some((e) => e.kind === kind)) || (kind === 'page' && section !== 'footer')) return;
    const id = `${kind}-${Date.now().toString(36)}`;
    const w = def.w;
    change((d) => {
      zoneOf(d, section).els.push({ id, kind, ...(kind === 'text' ? { text: '' } : {}), x: clamp(x, 0, 1 - w), y: clamp(y, 0, z.heightMm - 3), w, size: kind === 'name' ? 'xl' : kind === 'text' ? 'm' : 's', bold: kind === 'name', align: 'left' });
    });
    setSelected({ section, id });
  };

  // Déplacement et redimensionnement à la souris (ou au doigt) : le déplacement en pixels devient des millimètres, puis une fraction de la largeur.
  const onDown = (e: ReactPointerEvent, section: Section, el: CanvasEl, mode: 'move' | 'resize'): void => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gesture.current = { id: el.id, section, mode, startX: e.clientX, startY: e.clientY, x: el.x, y: el.y, w: el.w };
    setSelected({ section, id: el.id });
    setActive(section);
  };
  const onMove = (e: ReactPointerEvent): void => {
    const g = gesture.current;
    if (!g) return;
    const dx = (e.clientX - g.startX) / PX_PER_MM / cw;
    const dy = (e.clientY - g.startY) / PX_PER_MM;
    if (g.mode === 'resize') patch(g.section, g.id, { w: clamp(g.w + dx, 0.05, 1 - g.x) });
    else patch(g.section, g.id, { x: clamp(g.x + dx, 0, 1 - g.w), y: clamp(g.y + dy, 0, T[g.section].heightMm - 2) });
  };
  const onUp = (): void => { gesture.current = null; };
  const onKey = (e: KeyboardEvent, section: Section, el: CanvasEl): void => {
    const step = 0.5;
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(section, el.id); return; }
    const m = move[e.key];
    if (!m) return;
    e.preventDefault();
    patch(section, el.id, { x: clamp(el.x + m[0] / cw, 0, 1 - el.w), y: clamp(el.y + m[1], 0, T[section].heightMm - 2) });
  };
  const onDrop = (e: React.DragEvent<HTMLDivElement>, section: Section): void => {
    e.preventDefault();
    const kind = e.dataTransfer.getData('application/x-doc-el') as ElKind;
    if (!PALETTE.some((p) => p.kind === kind)) return;
    const r = e.currentTarget.getBoundingClientRect();
    add(section, kind, (e.clientX - r.left) / r.width, (e.clientY - r.top) / PX_PER_MM);
  };

  const save = (): void => { try { saveTemplate(tpl); setDirty(false); toast({ tone: 'success', title: t('templates.saved') }); } catch { toast({ tone: 'danger', title: t('templates.saveFailed') }); } };
  const reset = (): void => { change((d) => { const base = JSON.parse(JSON.stringify(DEFAULT_TEMPLATE)) as DocTemplate; if (target === 'a4') d.a4 = base.a4; else d.pos = base.pos; }); setSelected(null); };

  const shown = (e: CanvasEl): { text: string; empty: boolean } => {
    const text = elText(e, profile, legal);
    return text !== '' ? { text, empty: false } : { text: e.kind === 'text' ? t('templates.textEmpty') : `[${t(`templates.kinds.${e.kind}`)}]`, empty: true };
  };

  const zone = (section: Section) => {
    const z = T[section];
    return (
      <div key={section} className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={`text-xs font-medium ${active === section ? 'text-primary' : 'text-muted-foreground'}`}>{t(`templates.${section}`)}</p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">{t('templates.height', { mm: z.heightMm })}
            <input type="range" min={heightLimits(target, section)[0]} max={heightLimits(target, section)[1]} value={z.heightMm} aria-label={t('templates.heightLabel', { zone: t(`templates.${section}`) })}
              onChange={(e) => change((d) => { zoneOf(d, section).heightMm = Number(e.target.value); })} />
          </label>
        </div>
        <div role="group" aria-label={t(`templates.${section}`)} onPointerMove={onMove} onPointerUp={onUp} onPointerDown={() => { setSelected(null); setActive(section); }}
          onDragOver={(e) => { e.preventDefault(); setActive(section); }} onDrop={(e) => onDrop(e, section)}
          className={`relative overflow-hidden border bg-white text-black ${active === section ? 'border-primary' : 'border-dashed border-border'}`} style={{ width: `${cw}mm`, height: `${z.heightMm}mm`, touchAction: 'none' }}>
          {z.els.map((e) => {
            const isSel = selected?.id === e.id && selected.section === section;
            const base: React.CSSProperties = { position: 'absolute', left: `${e.x * 100}%`, top: `${e.y}mm`, width: `${e.w * 100}%` };
            const v = shown(e);
            return (
              <div key={e.id} role="button" tabIndex={0} aria-label={t(`templates.kinds.${e.kind}`)} aria-pressed={isSel} style={base}
                onPointerDown={(ev) => onDown(ev, section, e, 'move')} onKeyDown={(ev) => onKey(ev, section, e)} onFocus={() => setSelected({ section, id: e.id })}
                className={`cursor-move select-none outline-none ${isSel ? 'ring-2 ring-primary' : 'hover:ring-1 hover:ring-primary/50'}`}>
                {e.kind === 'rule' ? <div className="border-t-2 border-black" />
                  : e.kind === 'logo' ? (profile.logo ? <img src={profile.logo} alt="" draggable={false} className="h-auto w-full object-contain" /> : <div className="flex h-10 items-center justify-center bg-muted text-xs text-muted-foreground"><ImageIcon className="size-4" /></div>)
                  : e.kind === 'page' ? <div style={{ textAlign: e.align, fontSize: cssPx(e.size), fontWeight: e.bold ? 700 : 400 }}>{t('templates.pageSample')}</div>
                  : <div style={{ textAlign: e.align, fontSize: cssPx(e.size), lineHeight: 1.25, fontWeight: e.bold ? 700 : 400 }} className={v.empty ? 'italic text-gray-400' : ''}>{v.text}</div>}
                {isSel && <span onPointerDown={(ev) => onDown(ev, section, e, 'resize')} aria-label={t('templates.resize')} title={t('templates.resize')} className="absolute -right-1.5 top-1/2 h-4 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-sm bg-primary" />}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <Card title={t('templates.title')} description={t('templates.description')}
      actions={<div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" leftIcon={<RotateCcw className="size-4" />} onClick={reset}>{t('templates.reset')}</Button>
        <Button type="button" size="sm" leftIcon={<Save className="size-4" />} disabled={!dirty} onClick={save}>{t('templates.save')}</Button>
      </div>}>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label={t('templates.target')}>
        {(['a4', 'pos'] as const).map((x) => <Button key={x} size="sm" variant={target === x ? 'primary' : 'outline'} aria-pressed={target === x} onClick={() => { setTarget(x); setSelected(null); }}>{t(`templates.targets.${x}`)}</Button>)}
        {target === 'pos' && (
          <label className="flex items-center gap-2 text-sm">{t('templates.width')}
            <Select value={String(tpl.pos.widthMm)} onChange={(e) => change((d) => { d.pos.widthMm = Number(e.target.value) as 58 | 72 | 80; })}>{[58, 72, 80].map((w) => <option key={w} value={w}>{w} mm</option>)}</Select>
          </label>
        )}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">{t('templates.howTo')}</p>

      <div className="mb-4 rounded-lg border p-3">
        <p className="mb-2 text-sm font-medium">{t('templates.palette', { zone: t(`templates.${active}`) })}</p>
        <div className="flex flex-wrap gap-2">
          {PALETTE.map(({ kind, icon: Icon }) => {
            const blocked = (SINGLE.includes(kind) && T[active].els.some((e) => e.kind === kind)) || (kind === 'page' && active !== 'footer') || T[active].els.length >= MAX_ELS;
            return (
              <button key={kind} type="button" draggable={!blocked} disabled={blocked} onClick={() => add(active, kind, 0.02, 2)}
                onDragStart={(e) => { e.dataTransfer.setData('application/x-doc-el', kind); e.dataTransfer.effectAllowed = 'copy'; }}
                className="inline-flex cursor-grab items-center gap-1.5 rounded-md border bg-surface px-2.5 py-1.5 text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40">
                <Icon className="size-4" /><Plus className="size-3" />{t(`templates.kinds.${kind}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[auto_minmax(0,18rem)]">
        <div className="overflow-auto rounded-lg bg-muted/40 p-4">
          <div className="mx-auto w-fit space-y-2">
            {zone('header')}
            <div className="flex items-center justify-center border border-dashed border-border bg-white text-xs text-gray-400" style={{ width: `${cw}mm`, height: '28mm' }}>{t('templates.previewBody')}</div>
            {zone('footer')}
          </div>
        </div>

        <aside aria-label={t('templates.properties')} className="space-y-3 rounded-lg border p-3">
          <p className="text-sm font-medium">{t('templates.properties')}</p>
          {!sel || !selected ? <p className="text-sm text-muted-foreground">{t('templates.selectHint')}</p> : (
            <div className="space-y-3">
              <p className="text-sm">{t(`templates.kinds.${sel.kind}`)}</p>
              {sel.kind === 'text' && <FormField label={t('templates.kinds.text')}>{(c) => <Input {...c} maxLength={MAX_TEXT} value={sel.text ?? ''} placeholder={t('templates.textPlaceholder')} onChange={(e) => patch(selected.section, sel.id, { text: e.target.value })} />}</FormField>}
              {sel.kind !== 'rule' && sel.kind !== 'logo' && (
                <>
                  <div className="flex gap-1" role="group" aria-label={t('templates.align')}>
                    {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, Icon]) => (
                      <Button key={a} type="button" size="sm" variant={sel.align === a ? 'primary' : 'outline'} aria-label={t(`templates.aligns.${a}`)} aria-pressed={sel.align === a} leftIcon={<Icon className="size-4" />} onClick={() => patch(selected.section, sel.id, { align: a as Align })} />
                    ))}
                    <Button type="button" size="sm" variant={sel.bold ? 'primary' : 'outline'} aria-label={t('templates.bold')} aria-pressed={sel.bold} leftIcon={<Bold className="size-4" />} onClick={() => patch(selected.section, sel.id, { bold: !sel.bold })} />
                  </div>
                  <FormField label={t('templates.size')}>{(c) => <Select {...c} value={sel.size} onChange={(e) => patch(selected.section, sel.id, { size: e.target.value as Size })}>{(['s', 'm', 'l', 'xl'] as const).map((a) => <option key={a} value={a}>{t(`templates.sizes.${a}`)}</option>)}</Select>}</FormField>
                </>
              )}
              <Button type="button" size="sm" variant="outline" leftIcon={<Trash2 className="size-4" />} onClick={() => remove(selected.section, sel.id)}>{t('templates.remove')}</Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t('templates.keysHint')}</p>
        </aside>
      </div>
    </Card>
  );
}
