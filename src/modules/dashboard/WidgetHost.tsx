import { Component, Suspense, useEffect, useRef, useState, type ComponentType, type ErrorInfo, type LazyExoticComponent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/feedback/spinner';

/**
 * Un module du tableau de bord ne doit jamais faire tomber le reste de la page : en cas d'erreur d'affichage,
 * seule sa carte est remplacée par un message discret.
 */
class WidgetBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error('Tableau de bord : module en erreur', error, info.componentStack); }
  render(): ReactNode { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** Vrai dès que l'élément approche de l'écran (une fois vrai, le reste). Sans IntersectionObserver : vrai d'emblée. */
function useNearViewport(margin = '240px'): [React.RefObject<HTMLDivElement | null>, boolean] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !ref.current) return undefined;
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); observer.disconnect(); } }, { rootMargin: margin });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, margin]);
  return [ref, near];
}

/**
 * Charge un module du tableau de bord seulement quand il est proche de l'écran : son code (import dynamique) et ses données
 * ne sont demandés qu'à ce moment-là. Un module sous la ligne de flottaison ne coûte donc rien tant qu'on ne défile pas.
 */
export function WidgetHost({ Widget, minHeight = 'h-32' }: { Widget: LazyExoticComponent<ComponentType> | ComponentType; minHeight?: string }) {
  const { t } = useTranslation('dashboard');
  const [ref, near] = useNearViewport();
  const placeholder = <Skeleton className={minHeight} />;
  return (
    <div ref={ref}>
      {near ? (
        <WidgetBoundary fallback={<p role="status" className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('widgetFailed')}</p>}>
          <Suspense fallback={placeholder}><Widget /></Suspense>
        </WidgetBoundary>
      ) : placeholder}
    </div>
  );
}
