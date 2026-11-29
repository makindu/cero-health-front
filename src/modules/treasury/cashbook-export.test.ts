import { describe, expect, it } from 'vitest';
import { buildPrintHtml, buildXlsx, buildZip, crc32, type CashBookFull } from './cashbook-export';

const full: CashBookFull = {
  truncated: false,
  book: {
    currency: 'USD', openingMinor: 1000, closingMinor: 2250, entriesMinor: 1500, exitsMinor: 250, total: 2,
    rows: [], fund: { id: '1', description: 'Caisse <A>', userId: '5', userName: 'Marie & Co' },
  },
  rows: [
    { id: '1', date: '2026-11-02', type: 'entry', amountMinor: 1500, motif: 'Consultation', balanceMinor: 2500 },
    { id: '2', date: '2026-11-03', type: 'exit', amountMinor: 250, motif: 'Achat <gants>', balanceMinor: 2250 },
  ],
};
const text = (b: Uint8Array): string => new TextDecoder().decode(b);

describe('export du livre de caisse', () => {
  it('calcule le CRC32 attendu', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('produit une archive ZIP valide (en-tête, répertoire central, fin)', () => {
    const z = buildZip([{ name: 'a.txt', data: 'bonjour' }, { name: 'b.txt', data: 'monde' }]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(v.getUint16(z.length - 22 + 10, true)).toBe(2);
  });

  it('écrit un classeur avec les montants en nombres, l’ordre chronologique et les totaux', () => {
    const x = text(buildXlsx(full, '2026-11-01', '2026-11-30'));
    expect(x.startsWith('PK')).toBe(true);
    expect(x).toContain('xl/worksheets/sheet1.xml');
    expect(x).toContain('<v>15</v>');
    expect(x).toContain('<v>22.5</v>');
    expect(x.indexOf('Consultation')).toBeLessThan(x.indexOf('Achat &lt;gants&gt;'));
    expect(x).toContain('Marie &amp; Co');
    expect(x).toContain('01/11/2026');
  });

  it('prépare la page imprimable en échappant le contenu', () => {
    const h = buildPrintHtml(full, '', '', 'Clinique');
    expect(h).toContain('Caisse &lt;A&gt;');
    expect(h).toContain('Achat &lt;gants&gt;');
    expect(h).not.toContain('<gants>');
    expect(h).toContain('02/11/2026');
    expect(h).toContain('Clinique');
  });

  it('signale un export tronqué', () => {
    expect(buildPrintHtml({ ...full, truncated: true }, '', '', '')).toContain('réduisez la période');
  });
});
