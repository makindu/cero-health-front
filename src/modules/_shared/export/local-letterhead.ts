import { useEffect, useState } from 'react';
import { env } from '@/core/config/env';
import { a4Layout, readTemplate } from '../../administration/doc-template';
import { legalLines } from '../../administration/facility-letterhead';
import { readLocalProfile } from '../../administration/facility-api';
import type { DocLetterhead, DocLogo } from './document-model';

/** Dimensions d'un JPEG (lecture du premier marqueur SOF) ; null si le fichier n'est pas un JPEG lisible. */
function jpegInfo(b: Uint8Array): { width: number; height: number; components: 1 | 3 } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const m = b[i + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const comps = b[i + 9]!;
      return comps === 1 || comps === 3 ? { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]!, components: comps } : null;
    }
    i += 2 + ((b[i + 2]! << 8) | b[i + 3]!);
  }
  return null;
}
/** Logos PNG converties en JPEG (le PDF n'intègre que du JPEG) : calculé une fois, puis relu sans attente. */
/** Largeur utile du PDF A4 en points (595 - 2 x 48). */
const A4_CONTENT_PT = 499;
/** Largeur utile d'une page A4 en paysage (842 pt moins les deux marges de 48 pt). */
export const LANDSCAPE_CONTENT_PT = 746;
const jpegCache = new Map<string, string>();
async function toJpeg(dataUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => { const el = new Image(); el.onload = () => resolve(el); el.onerror = () => reject(new Error('image')); el.src = dataUrl; });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, img.width); canvas.height = Math.max(1, img.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.92);
}
/** Prépare le logo de l'établissement pour le PDF dès l'ouverture d'un écran qui imprime ; sans effet hors démo ou sans logo. */
export function useLetterheadReady(): void {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!env.localMode) return;
    const url = readLocalProfile().logo;
    if (!url || /^data:image\/jpe?g/i.test(url) || jpegCache.has(url)) return;
    void toJpeg(url).then((j) => { jpegCache.set(url, j); bump((n) => n + 1); }).catch(() => undefined);
  }, []);
}
function logoOf(source: string | undefined): DocLogo | undefined {
  const dataUrl = source && !/^data:image\/jpe?g/i.test(source) ? jpegCache.get(source) : source;
  const m = /^data:image\/jpe?g;base64,(.+)$/i.exec(dataUrl ?? '');
  if (!m) return undefined;
  try {
    const bin = atob(m[1]!);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const info = jpegInfo(bytes);
    return info ? { bytes, ...info } : undefined;
  } catch { return undefined; }
}

/**
 * En-tête des PDF : en mode local, la fiche de l'établissement saisie dans Administration (nom, adresse, contacts, numéros légaux, logo JPEG) ;
 * sinon, au moins le nom de l'établissement choisi à la connexion.
 */
export function documentLetterhead(facilityName: string | undefined, widthPt: number = A4_CONTENT_PT): DocLetterhead | undefined {
  if (env.localMode) {
    const p = readLocalProfile();
    const name = p.name || facilityName || '';
    const legal = legalLines(p);
    const lines = [[p.address, p.phone, p.mail].filter(Boolean).join(' · '), legal.join(' · ')].filter((x) => x !== '');
    const logo = logoOf(p.logo);
    // Disposition choisie dans Administration → Modèles de documents (en-tête et pied de page A4).
    const { header, footer } = a4Layout(readTemplate(), widthPt, p, legal, logo !== undefined);
    return name !== '' || lines.length > 0 || logo ? { name, lines, ...(logo ? { logo } : {}), layout: header, footer } : undefined;
  }
  return facilityName ? { name: facilityName, lines: [] } : undefined;
}
