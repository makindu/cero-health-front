import { decimalsOf } from '@/core/money/money';
import { localLetterheadHtml } from '../administration/facility-letterhead';
import { apiTreasury, type CashBook, type CashBookRow } from './treasury-api';

/** Export du livre de caisse : Excel (.xlsx écrit sans bibliothèque) et PDF (fenêtre d'impression). Toutes les lignes de la période, pas seulement la page affichée. */

const PAGE = 200; // maximum accepté par le serveur
const MAX_PAGES = 25; // garde-fou : 5 000 mouvements

export interface CashBookFull { book: CashBook; rows: CashBookRow[]; truncated: boolean }

/** Lit toutes les pages de la période ; les lignes sont rendues dans l'ordre chronologique (du plus ancien au plus récent). */
export async function fetchFullCashBook(fundId: string, from: string, to: string): Promise<CashBookFull> {
  const first = await apiTreasury.cashBook(fundId, { from, to, page: 1, perPage: PAGE });
  const rows = [...first.rows];
  const pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(first.total / PAGE)));
  for (let p = 2; p <= pages; p += 1) rows.push(...(await apiTreasury.cashBook(fundId, { from, to, page: p, perPage: PAGE })).rows);
  return { book: first, rows: rows.reverse(), truncated: first.total > PAGE * MAX_PAGES };
}

const major = (minor: number, currency: string): number => minor / 10 ** decimalsOf(currency);
const dateFr = (iso: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);
const fileStem = (b: CashBook, from: string, to: string): string =>
  `livre-de-caisse-${(b.fund.description || b.fund.userName || 'caisse').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}${from ? `-du-${from}` : ''}${to ? `-au-${to}` : ''}`;

// ---------------------------------------------------------------- ZIP minimal (sans compression) : suffisant pour un classeur .xlsx

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZip(files: { name: string; data: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
  const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n, true);
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.data);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800); u16(lv, 8, 0); u16(lv, 10, 0); u16(lv, 12, 0x21);
    u32(lv, 14, crc); u32(lv, 18, data.length); u32(lv, 22, data.length); u16(lv, 26, name.length); u16(lv, 28, 0);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0x21);
    u32(cv, 16, crc); u32(cv, 20, data.length); u32(cv, 24, data.length); u16(cv, 28, name.length); u32(cv, 42, offset);
    cen.set(name, 46);
    parts.push(local, data);
    central.push(cen);
    offset += local.length + data.length;
  }
  const cenSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 8, files.length); u16(ev, 10, files.length); u32(ev, 12, cenSize); u32(ev, 16, offset);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// ---------------------------------------------------------------- classeur .xlsx

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type Cell = { v: string | number; s?: number };
const colName = (i: number): string => String.fromCharCode(65 + i);

function sheetXml(grid: Cell[][]): string {
  const rows = grid.map((cells, r) => {
    const cs = cells.map((c, i) => {
      const ref = `${colName(i)}${r + 1}`;
      const s = c.s ? ` s="${c.s}"` : '';
      if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`;
      return c.v === '' ? '' : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
    }).join('');
    return `<row r="${r + 1}">${cs}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="46" customWidth="1"/><col min="3" max="5" width="18" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`;
}

/** Styles : 0 normal, 1 gras, 2 montant, 3 montant gras (2 décimales) ; 4 montant, 5 montant gras (0 décimale). */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`;

export function buildXlsx(full: CashBookFull, from: string, to: string): Uint8Array {
  const { book, rows } = full;
  const cur = book.currency;
  const amt = (minor: number, bold = false): Cell => ({ v: major(minor, cur), s: (decimalsOf(cur) === 0 ? 4 : 2) + (bold ? 1 : 0) });
  const grid: Cell[][] = [
    [{ v: 'Livre de caisse', s: 1 }],
    [{ v: 'Caisse', s: 1 }, { v: `${book.fund.description || '—'} · ${book.fund.userName || ''} · ${cur}` }],
    [{ v: 'Période', s: 1 }, { v: `${from ? dateFr(from) : 'début'} → ${to ? dateFr(to) : "aujourd'hui"}` }],
    [{ v: 'Solde d’ouverture', s: 1 }, amt(book.openingMinor, true)],
    [],
    [{ v: 'Date', s: 1 }, { v: 'Libellé', s: 1 }, { v: 'Entrée', s: 1 }, { v: 'Sortie', s: 1 }, { v: 'Solde', s: 1 }],
    ...rows.map((r): Cell[] => [{ v: dateFr(r.date) }, { v: r.motif || '—' }, r.type === 'entry' ? amt(r.amountMinor) : { v: '' }, r.type === 'exit' ? amt(r.amountMinor) : { v: '' }, amt(r.balanceMinor)]),
    [],
    [{ v: 'Total', s: 1 }, { v: '' }, amt(book.entriesMinor, true), amt(book.exitsMinor, true), amt(book.closingMinor, true)],
    [{ v: 'Solde de clôture', s: 1 }, amt(book.closingMinor, true)],
    ...(full.truncated ? [[{ v: `Export limité aux ${PAGE * MAX_PAGES} premiers mouvements : réduisez la période.` } as Cell]] : []),
  ];
  return buildZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Livre de caisse" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml(grid) },
  ]);
}

// ---------------------------------------------------------------- PDF (fenêtre d'impression)

const fmt = (minor: number, cur: string): string => major(minor, cur).toLocaleString('fr-FR', { minimumFractionDigits: decimalsOf(cur), maximumFractionDigits: decimalsOf(cur) });

export function buildPrintHtml(full: CashBookFull, from: string, to: string, facility: string): string {
  const lh = localLetterheadHtml(false);
  const { book, rows } = full;
  const cur = book.currency;
  const body = rows.map((r) => `<tr><td>${esc(dateFr(r.date))}</td><td>${esc(r.motif || '—')}</td><td class="n">${r.type === 'entry' ? fmt(r.amountMinor, cur) : ''}</td><td class="n">${r.type === 'exit' ? fmt(r.amountMinor, cur) : ''}</td><td class="n">${fmt(r.balanceMinor, cur)}</td></tr>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(fileStem(book, from, to))}</title><style>
@page{size:A4;margin:14mm}body{font:12px/1.4 Arial,Helvetica,sans-serif;color:#111}h1{font-size:18px;margin:0 0 4px}p{margin:2px 0}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left}th{background:#eee}.n{text-align:right;white-space:nowrap}
tfoot td{font-weight:bold;background:#f6f6f6}thead{display:table-header-group}tr{page-break-inside:avoid}.note{color:#a00;margin-top:8px}</style></head><body>
${lh ?? ''}<h1>Livre de caisse</h1>${!lh && facility ? `<p>${esc(facility)}</p>` : ''}
<p><b>Caisse :</b> ${esc(`${book.fund.description || '—'} · ${book.fund.userName || ''} · ${cur}`)}</p>
<p><b>Période :</b> ${esc(from ? dateFr(from) : 'début')} → ${esc(to ? dateFr(to) : "aujourd'hui")}</p>
<p><b>Solde d’ouverture :</b> ${fmt(book.openingMinor, cur)} ${esc(cur)}</p>
<table><thead><tr><th>Date</th><th>Libellé</th><th class="n">Entrée</th><th class="n">Sortie</th><th class="n">Solde</th></tr></thead><tbody>${body}</tbody>
<tfoot><tr><td colspan="2">Total · solde de clôture</td><td class="n">${fmt(book.entriesMinor, cur)}</td><td class="n">${fmt(book.exitsMinor, cur)}</td><td class="n">${fmt(book.closingMinor, cur)}</td></tr></tfoot></table>
${full.truncated ? `<p class="note">Export limité aux ${PAGE * MAX_PAGES} premiers mouvements : réduisez la période.</p>` : ''}
<p style="margin-top:10px;color:#666">Édité le ${new Date().toLocaleString('fr-FR')}</p></body></html>`;
}

// ---------------------------------------------------------------- actions du navigateur

function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadXlsx(full: CashBookFull, from: string, to: string): void {
  download(buildXlsx(full, from, to), `${fileStem(full.book, from, to)}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/** Ouvre la fenêtre d'impression (« Enregistrer en PDF »), sans fenêtre contextuelle bloquable : un cadre caché reçoit le document. */
export function printPdf(full: CashBookFull, from: string, to: string, facility: string): void {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) { frame.remove(); return; }
  doc.open(); doc.write(buildPrintHtml(full, from, to, facility)); doc.close();
  const win = frame.contentWindow;
  win.onafterprint = () => frame.remove();
  setTimeout(() => { win.focus(); win.print(); }, 250);
  setTimeout(() => frame.remove(), 120000);
}
