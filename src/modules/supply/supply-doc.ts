/** Bon de commande imprimable d'une demande d'approvisionnement : lignes, montants et chaîne de signatures. */
import type { DocBlock } from '../_shared/export/document-model';
import type { SupplyLine, SupplyRequest } from './supply-rules';

export interface SupplyDocLabels {
  title: (number: string) => string; money: (minor: number) => string; number: (n: number) => string; date: (iso: string) => string; unknown: string;
  facts: { requester: string; service: string; date: string; subject: string; neededBy: string; destination: string; status: string; authorized: string };
  headers: readonly [string, string, string, string, string]; total: string; estimated: string; status: string;
  steps: { requested: string; checked: string; approved: string; received: string; closed: string };
  signature: readonly [string, string, string, string]; generated: string;
}

export function supplyBlocks(r: SupplyRequest, L: SupplyDocLabels): DocBlock[] {
  // Quantité retenue : accordée si la vérification est faite, sinon demandée. Total au prix reçu s'il existe, sinon au prix unitaire fixé.
  const qty = (l: SupplyLine): number => l.received ?? l.granted ?? l.requested;
  const price = (l: SupplyLine): number | undefined => l.unitCost ?? l.estimate;
  const live = r.checked ? r.lines.filter((l) => (l.granted ?? 0) > 0) : r.lines;
  const est = { amount: live.reduce((x, l) => x + Math.round(qty(l) * (price(l) ?? 0)), 0), complete: live.every((l) => price(l) !== undefined) };
  const body = r.lines.map((l): string[] => [
    l.label, `${L.number(l.requested)} ${l.unit}`.trim(), l.granted === undefined ? L.unknown : `${L.number(l.granted)} ${l.unit}`.trim(),
    price(l) === undefined ? L.unknown : L.money(price(l)!), price(l) === undefined ? L.unknown : L.money(Math.round(qty(l) * price(l)!)),
  ]);
  const step = (label: string, s: { by: string; at: string; note?: string } | undefined): string[] => (s ? [`${label} : ${s.by} · ${L.date(s.at)}${s.note ? ` — ${s.note}` : ''}`] : []);
  return [
    { kind: 'title', text: L.title(r.number) },
    { kind: 'facts', rows: [
      { label: L.facts.requester, value: r.created.by }, { label: L.facts.service, value: r.unitName ?? L.unknown }, { label: L.facts.date, value: L.date(r.created.at) },
      { label: L.facts.subject, value: r.subject }, { label: L.facts.neededBy, value: r.neededBy ? L.date(r.neededBy) : L.unknown }, { label: L.facts.destination, value: r.toStoreName },
      { label: L.facts.status, value: L.status }, { label: L.facts.authorized, value: r.approved ? L.money(r.approved.authorized) : L.unknown },
    ] },
    { kind: 'table', head: L.headers, rows: [...body, ['', '', '', est.complete ? L.total : L.estimated, est.complete ? L.money(est.amount) : L.unknown]], widths: [34, 14, 14, 12, 14], align: ['left', 'right', 'right', 'right', 'right'] },
    ...[...step(L.steps.requested, r.created), ...step(L.steps.checked, r.checked), ...step(L.steps.approved, r.approved), ...step(L.steps.received, r.received), ...step(L.steps.closed, r.closed)].map((text): DocBlock => ({ kind: 'paragraph', text })),
    { kind: 'meta', text: L.generated },
    { kind: 'signature', labels: L.signature },
  ];
}
