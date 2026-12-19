import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { GripVertical } from 'lucide-react';

const KEY = 'health.structure.toolbarOffset';
interface Offset { x: number; y: number }
const read = (): Offset => {
  try { const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null') as Offset | null; if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) return v; } catch { /* position par défaut */ }
  return { x: 0, y: 0 };
};

/**
 * Barre d'outils flottante déplaçable : on la saisit par la poignée à gauche (souris, doigt ou clavier : flèches, Maj pour aller plus vite)
 * et on la repose où elle gêne le moins. Elle reste toujours dans la zone ; double clic sur la poignée (ou Début) = position d'origine.
 * La position est mémorisée.
 */
export function DraggableBar({ bounds, children }: { bounds: RefObject<HTMLElement | null>; children: ReactNode }) {
  const { t } = useTranslation('administration');
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; start: Offset; minX: number; maxX: number; minY: number; maxY: number } | null>(null);
  const [offset, setOffset] = useState<Offset>(read);
  const [moving, setMoving] = useState(false);
  const save = (o: Offset): void => { try { globalThis.localStorage?.setItem(KEY, JSON.stringify(o)); } catch { /* position non conservée */ } };

  /** Limites de déplacement pour que la barre reste entièrement visible dans la zone. */
  const limits = useCallback((current: Offset) => {
    const b = bar.current?.getBoundingClientRect();
    const r = bounds.current?.getBoundingClientRect();
    if (!b || !r) return null;
    return { minX: current.x - (b.left - r.left), maxX: current.x + (r.right - b.right), minY: current.y - (b.top - r.top), maxY: current.y + (r.bottom - b.bottom) };
  }, [bounds]);
  const clamp = useCallback((o: Offset): Offset => {
    const l = limits(o);
    return l ? { x: Math.min(Math.max(o.x, Math.min(l.minX, 0)), Math.max(l.maxX, 0)), y: Math.min(Math.max(o.y, Math.min(l.minY, 0)), Math.max(l.maxY, 0)) } : o;
  }, [limits]);

  // Zone redimensionnée (fenêtre, plein écran) : on ramène la barre dans la zone.
  useEffect(() => {
    const fix = (): void => setOffset((o) => { const n = clamp(o); return n.x === o.x && n.y === o.y ? o : n; });
    fix();
    window.addEventListener('resize', fix);
    document.addEventListener('fullscreenchange', fix);
    return () => { window.removeEventListener('resize', fix); document.removeEventListener('fullscreenchange', fix); };
  }, [clamp]);

  const down = (e: PointerEvent<HTMLButtonElement>): void => {
    const l = limits(offset);
    if (!l || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, start: offset, ...l };
    setMoving(true);
  };
  const move = (e: PointerEvent<HTMLButtonElement>): void => {
    const d = drag.current;
    if (!d) return;
    setOffset({ x: Math.min(Math.max(d.start.x + e.clientX - d.px, d.minX), d.maxX), y: Math.min(Math.max(d.start.y + e.clientY - d.py, d.minY), d.maxY) });
  };
  const up = (): void => { if (!drag.current) return; drag.current = null; setMoving(false); setOffset((o) => { save(o); return o; }); };
  const reset = (): void => { const o = { x: 0, y: 0 }; setOffset(o); save(o); };
  const key = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const step = e.shiftKey ? 64 : 16;
    const delta: Offset | null = e.key === 'ArrowLeft' ? { x: -step, y: 0 } : e.key === 'ArrowRight' ? { x: step, y: 0 } : e.key === 'ArrowUp' ? { x: 0, y: -step } : e.key === 'ArrowDown' ? { x: 0, y: step } : null;
    if (e.key === 'Home') { e.preventDefault(); reset(); return; }
    if (!delta) return;
    e.preventDefault();
    const next = clamp({ x: offset.x + delta.x, y: offset.y + delta.y });
    setOffset(next);
    save(next);
  };

  return (
    <div ref={bar} style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      className={`absolute start-3 top-3 z-10 flex max-w-[calc(100%-5.5rem)] flex-wrap items-center gap-1 rounded-md border border-border bg-surface p-1 ${moving ? 'shadow-lg' : 'shadow-sm'}`}>
      <button type="button" aria-label={t('structure.view.move.label')} title={t('structure.view.move.hint')}
        className={`inline-flex h-8 w-5 touch-none items-center justify-center rounded text-muted-foreground hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary ${moving ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={reset} onKeyDown={key}>
        <GripVertical className="size-4" aria-hidden />
      </button>
      {children}
    </div>
  );
}
