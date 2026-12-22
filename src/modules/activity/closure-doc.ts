/** Document d'une clôture mensuelle : les parties choisies par l'entreprise (modèle), avec les chiffres figés à la clôture. */
import type { DocBlock } from '../_shared/export/document-model';
import { closureSections, type SectionBlock, type SectionLabels } from './closure-sections';
import type { MonthClosure } from './closure-ref';
import type { ClosureTemplate } from './closure-template';

export interface ClosureLabels {
  title: string; closedLine: string; frozen: string; note: string; titleOf: (id: string) => string; sections: SectionLabels; signature: readonly string[];
}

export const closureBlockList = (c: MonthClosure, template: ClosureTemplate, l: ClosureLabels): SectionBlock[] => closureSections(c, template, l.titleOf, l.sections);

export function closureBlocks(c: MonthClosure, template: ClosureTemplate, l: ClosureLabels): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: 'title', text: l.title }, { kind: 'meta', text: l.closedLine }, { kind: 'note', text: l.frozen }];
  for (const b of closureBlockList(c, template, l)) {
    blocks.push({ kind: 'heading', text: b.heading });
    if (b.text) for (const line of b.text.split(/\r?\n/)) blocks.push({ kind: 'note', text: line === '' ? ' ' : line });
    else if (b.empty) blocks.push({ kind: 'note', text: b.empty });
    else blocks.push({ kind: 'table', head: b.head, rows: b.rows, widths: b.widths, align: b.align });
    if (b.note) blocks.push({ kind: 'note', text: b.note });
  }
  blocks.push({ kind: 'note', text: l.note }, { kind: 'signature', labels: l.signature });
  return blocks;
}
