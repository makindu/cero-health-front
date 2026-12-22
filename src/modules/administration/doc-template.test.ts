import { afterEach, describe, expect, it } from 'vitest';
import { buildDocumentPdf } from '../_shared/export/document-pdf';
import { a4Layout, DEFAULT_TEMPLATE, elText, footerHtml, headerHtml, readTemplate, saveTemplate, type DocTemplate } from './doc-template';
import { EMPTY_LOCAL_PROFILE, type FacilityProfile } from './facility-api';

const profile: FacilityProfile = { ...EMPTY_LOCAL_PROFILE, name: 'Centre <Test>', address: 'Goma', phone: '+243 1', mail: 'a@b.cd', website: '', rccm: 'R1' };
const copy = (): DocTemplate => JSON.parse(JSON.stringify(DEFAULT_TEMPLATE)) as DocTemplate;
const latin = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('modèles d\'en-tête et de pied de page (zones libres)', () => {
  afterEach(() => localStorage.clear());

  it('les valeurs viennent de la fiche de l\'établissement ; un texte vide n\'imprime rien', () => {
    const t = copy();
    const get = (kind: string) => t.a4.header.els.find((e) => e.kind === kind)!;
    expect(elText(get('name'), profile, [])).toBe('Centre <Test>');
    expect(elText(get('contacts'), profile, [])).toBe('+243 1 · a@b.cd');
    expect(elText(get('legal'), profile, ['RCCM : R1'])).toBe('RCCM : R1');
    expect(elText(get('legal'), profile, [])).toBe('');
  });

  it('enregistre, relit, borne les positions et se remet d\'un stockage abîmé', () => {
    const t = copy();
    t.a4.footer.els.push({ id: 'x', kind: 'text', text: 'Merci', x: 0.1, y: 5, w: 0.5, size: 's', bold: false, align: 'center' });
    t.pos.widthMm = 58;
    saveTemplate(t);
    const back = readTemplate();
    expect(back.a4.footer.els.find((e) => e.id === 'x')).toMatchObject({ text: 'Merci', align: 'center', x: 0.1 });
    expect(back.pos.widthMm).toBe(58);
    localStorage.setItem('health-doc-template-v2-local', '{abîmé');
    expect(readTemplate()).toEqual(DEFAULT_TEMPLATE);
    localStorage.setItem('health-doc-template-v2-local', JSON.stringify({ a4: { header: { heightMm: 9999, els: [{ kind: 'inconnu' }, { kind: 'name', x: 5, y: -3, w: 0.4, size: 'énorme' }, { kind: 'page' }] } } }));
    const odd = readTemplate().a4.header;
    expect(odd.heightMm).toBe(70);
    expect(odd.els).toHaveLength(1);
    expect(odd.els[0]).toMatchObject({ kind: 'name', x: 0.6, y: 0, size: 'm' });
  });

  it('l\'HTML (factures, tickets) place les éléments et échappe les textes', () => {
    const html = headerHtml('a4', copy(), profile, []);
    expect(html).toContain('Centre &lt;Test&gt;');
    expect(html).not.toContain('<Test>');
    expect(html).toContain('position:absolute');
    const t = copy();
    t.pos.footer.els.push({ id: 'f', kind: 'text', text: 'Merci <b>', x: 0, y: 2, w: 1, size: 's', bold: true, align: 'center' });
    expect(footerHtml('pos', t, profile, [])).toContain('Merci &lt;b&gt;');
    expect(footerHtml('pos', copy(), profile, [])).toBe('');
  });

  it('le PDF dessine les éléments du modèle, le pied de page choisi et le numéro de page', () => {
    const t = copy();
    t.a4.footer.els.push({ id: 'x', kind: 'text', text: 'Pied personnalise', x: 0, y: 6, w: 0.6, size: 's', bold: false, align: 'left' });
    const { header, footer } = a4Layout(t, 499, profile, ['RCCM : R1'], false);
    expect(header.els.some((e) => e.kind === 'logo')).toBe(false);
    const bytes = buildDocumentPdf([{ kind: 'title', text: 'Doc' }], { title: 'Doc', footer: 'f', letterhead: { name: profile.name, lines: [], layout: header, footer } });
    const text = latin(bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('Pied personnalise');
    expect(text).toContain('Goma');
    expect(text).toContain('RCCM : R1');
    expect(text).toContain('Page 1 / 1');
  });
});
