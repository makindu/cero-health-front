import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LocateFixed, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { DraggableBar } from './DraggableBar';
import { MAX_K, MIN_K, STEP, clampPan, fitView, kToSlider, sliderToK, wheelFactor, zoomAt, type View } from './pan-zoom-math';

const IGNORE = 'button,a,input,select,textarea,[data-pz-ignore]';
const reducedMotion = (): boolean => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const BUTTON = 'inline-flex size-9 items-center justify-center rounded-md text-foreground hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40 disabled:hover:bg-transparent';

/**
 * Zone déplaçable et zoomable, à la manière d'une carte : glisser pour se déplacer, molette (avec Ctrl) ou pincement pour zoomer
 * autour du curseur, double clic, boutons + / −, curseur, « Ajuster », plein écran, clavier (+ − 0 et flèches).
 * Le contenu est dessiné une seule fois : seule une transformation CSS change, donc c'est fluide même pour un grand organigramme.
 */
export function PanZoom({ label, children, floor = 0.5, className, overlay, canvas = 'bg-surface-muted' }: { label: string; children: ReactNode; /** Hauteur de la zone (classes Tailwind). */ className?: string; /** Commandes propres au contenu, posées en haut à gauche, sur la zone elle-même (rien au-dessus). */ overlay?: ReactNode; /** Fond de la zone (classe Tailwind). */ canvas?: string; /** Échelle minimale du cadrage initial (en dessous, on préfère rester lisible et laisser déplacer). */ floor?: number }) {
  const { t } = useTranslation('administration');
  const helpId = useId();
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const autoFit = useRef(true);
  const fullRef = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mid: { x: number; y: number } } | null>(null);
  const hintTimer = useRef<number | undefined>(undefined);
  const [zoom, setZoom] = useState(1);
  const [ready, setReady] = useState(false);
  const [full, setFull] = useState(false);
  const [hint, setHint] = useState(false);
  const [dragging, setDragging] = useState(false);

  const sizes = useCallback(() => {
    const c = content.current;
    const b = box.current;
    return { c: { w: c?.offsetWidth ?? 0, h: c?.offsetHeight ?? 0 }, b: { w: b?.clientWidth ?? 0, h: b?.clientHeight ?? 0 } };
  }, []);

  const apply = useCallback((next: View, animate = false) => {
    const el = content.current;
    if (!el) return;
    const { c, b } = sizes();
    const v = clampPan(next, c, b);
    view.current = v;
    el.style.transition = animate && !reducedMotion() ? 'transform 180ms ease-out' : 'none';
    el.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
    setZoom(v.k);
  }, [sizes]);

  const hasOverlay = Boolean(overlay);
  const fit = useCallback((readable: boolean, animate: boolean) => {
    const { c, b } = sizes();
    apply(fitView(c, b, { readable, floor, top: hasOverlay ? 64 : 0 }), animate);
  }, [apply, sizes, floor, hasOverlay]);

  const zoomTo = useCallback((nextK: number, at?: { x: number; y: number }, animate = true) => {
    const b = box.current;
    if (!b) return;
    autoFit.current = false;
    const p = at ?? { x: b.clientWidth / 2, y: b.clientHeight / 2 };
    apply(zoomAt(view.current, p.x, p.y, nextK), animate);
  }, [apply]);

  const showHint = useCallback(() => {
    setHint(true);
    window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHint(false), 1800);
  }, []);

  // Cadrage initial puis suivi des changements de taille (rotation, plein écran, unités repliées) tant que la personne n'a rien déplacé.
  useEffect(() => {
    const onResize = (): void => {
      const { c, b } = sizes();
      if (c.w === 0 || b.w === 0) return;
      if (autoFit.current) fit(true, false); else apply(view.current);
      setReady(true);
    };
    const observer = new ResizeObserver(onResize);
    if (box.current) observer.observe(box.current);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [apply, fit, sizes]);

  // Molette : Ctrl (ou pincement du pavé tactile) zoome ; sans Ctrl la page défile normalement, sauf en plein écran.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      if (!(e.ctrlKey || e.metaKey || fullRef.current)) { showHint(); return; }
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomTo(view.current.k * wheelFactor(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY), { x: e.clientX - r.left, y: e.clientY - r.top }, false);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [showHint, zoomTo]);

  useEffect(() => {
    const onChange = (): void => { const on = document.fullscreenElement === root.current; fullRef.current = on; setFull(on); };
    document.addEventListener('fullscreenchange', onChange);
    return () => { document.removeEventListener('fullscreenchange', onChange); window.clearTimeout(hintTimer.current); };
  }, []);

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = box.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };
  const startPinch = (): void => {
    const [a, b] = [...pointers.current.values()];
    if (!a || !b) { pinch.current = null; return; }
    pinch.current = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest(IGNORE)) return;
    autoFit.current = false;
    pointers.current.set(e.pointerId, local(e));
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    if (pointers.current.size === 2) startPinch();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const previous = pointers.current.get(e.pointerId);
    if (!previous) return;
    const now = local(e);
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size === 1) {
      apply({ ...view.current, x: view.current.x + now.x - previous.x, y: view.current.y + now.y - previous.y });
    } else if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const zoomed = zoomAt(view.current, mid.x, mid.y, view.current.k * (dist / pinch.current.dist));
      apply({ ...zoomed, x: zoomed.x + mid.x - pinch.current.mid.x, y: zoomed.y + mid.y - pinch.current.mid.y });
      pinch.current = { dist, mid };
    }
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>): void => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
    if (pointers.current.size === 2) startPinch();
    if (pointers.current.size === 0) setDragging(false);
  };
  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).closest(IGNORE)) return;
    zoomTo(view.current.k * (e.shiftKey ? 1 / 2 : 2), local(e));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget) return;
    const pan = e.shiftKey ? 192 : 48;
    const moves: Record<string, [number, number]> = { ArrowLeft: [pan, 0], ArrowRight: [-pan, 0], ArrowUp: [0, pan], ArrowDown: [0, -pan] };
    const move = moves[e.key];
    if (move) { e.preventDefault(); autoFit.current = false; apply({ ...view.current, x: view.current.x + move[0], y: view.current.y + move[1] }); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(view.current.k * STEP); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(view.current.k / STEP); }
    else if (e.key === '0') { e.preventDefault(); autoFit.current = true; fit(false, true); }
  };

  const canFull = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const toggleFull = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.();
  };
  const percent = `${Math.round(zoom * 100)} %`;

  return (
    <div ref={root} className={`relative overflow-hidden ${canvas} ${full ? 'h-screen' : `${className ?? 'h-[65vh] min-h-96'} rounded-lg border border-border`}`}>
      <div ref={box} tabIndex={0} role="group" aria-label={label} aria-describedby={helpId}
        className={`absolute inset-0 touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-primary ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onDoubleClick={onDoubleClick} onKeyDown={onKeyDown}>
        <div ref={content} className="absolute left-0 top-0 w-max origin-top-left will-change-transform" style={{ visibility: ready ? 'visible' : 'hidden', transformOrigin: '0 0' }}>
          {children}
        </div>
      </div>
      <p id={helpId} className="sr-only">{t('structure.view.zoom.keys')}</p>
      {overlay && <DraggableBar bounds={root}>{overlay}</DraggableBar>}

      <div className="absolute end-3 top-3 z-10 flex flex-col items-center gap-2">
        <button type="button" className={`${BUTTON} border border-border bg-surface shadow-sm`} title={t('structure.view.zoom.fit')} aria-label={t('structure.view.zoom.fit')} onClick={() => { autoFit.current = true; fit(false, true); }}>
          <LocateFixed className="size-4" aria-hidden />
        </button>
        <div className="flex flex-col items-center rounded-md border border-border bg-surface shadow-sm">
          <button type="button" className={BUTTON} title={t('structure.view.zoom.in')} aria-label={t('structure.view.zoom.in')} disabled={zoom >= MAX_K - 0.001} onClick={() => zoomTo(view.current.k * STEP)}><Plus className="size-4" aria-hidden /></button>
          <input type="range" min={0} max={100} step={1} value={kToSlider(zoom)} aria-label={t('structure.view.zoom.level')} aria-valuetext={percent}
            onChange={(e) => zoomTo(sliderToK(Number(e.target.value)), undefined, false)}
            className="my-1 h-28 w-6 cursor-pointer accent-primary [direction:rtl] [writing-mode:vertical-lr]" />
          <button type="button" className={BUTTON} title={t('structure.view.zoom.out')} aria-label={t('structure.view.zoom.out')} disabled={zoom <= MIN_K + 0.001} onClick={() => zoomTo(view.current.k / STEP)}><Minus className="size-4" aria-hidden /></button>
        </div>
        {canFull && (
          <button type="button" className={`${BUTTON} border border-border bg-surface shadow-sm`} title={full ? t('structure.view.zoom.exitFull') : t('structure.view.zoom.full')} aria-label={full ? t('structure.view.zoom.exitFull') : t('structure.view.zoom.full')} onClick={toggleFull}>
            {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
          </button>
        )}
      </div>

      <p className="pointer-events-none absolute bottom-3 start-3 rounded-md border border-border bg-surface px-2 py-0.5 text-xs text-muted-foreground shadow-sm" aria-hidden>{percent}</p>
      {hint && <p role="status" className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-foreground shadow">{t('structure.view.zoom.ctrlHint')}</p>}
    </div>
  );
}
