import { healthClient } from '@/core/api';

/**
 * Transferts entre magasins et droits par magasin, sur l'API HEALTH.
 * Statuts : pending → in_transit (validé : le stock est sorti de l'origine, lot par lot) → received ; ou rejected / cancelled.
 */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);
const keyed = (key: string): { headers: Record<string, string> } => ({ headers: { 'Idempotency-Key': key } });

export const TRANSFER_STATUSES = ['pending', 'in_transit', 'received', 'rejected', 'cancelled'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

/** Droits d'un membre sur un magasin (en plus du niveau de stock). */
export const STORE_RIGHTS = ['receive', 'issue', 'transfer', 'validateTransfer', 'receiveTransfer', 'count', 'validateCount'] as const;
export type StoreRightCode = (typeof STORE_RIGHTS)[number];

export interface TransferLot { lotId: string; quantity: number; expiresAt: string; unitCost: string; batch: string }
export interface TransferLine { itemId: string; label: string; unit: string; requested: number; sent: number | null; received: number | null; shortReason: string; lots: TransferLot[] }
export interface StoreTransfer {
  id: string; number: string; status: TransferStatus; fromId: string; fromName: string; toId: string; toName: string; note: string; createdAt: string;
  lines: TransferLine[];
  validation: { at: string; note: string } | null; closing: { at: string; reason: string } | null; reception: { at: string; note: string } | null;
}
export interface TransferInput { fromId: string; toId: string; note: string; lines: { itemId: string; quantity: number }[] }
export interface ReceiveLineInput { itemId: string; quantity: number; reason: string }

export function transferFrom(r: Row): StoreTransfer {
  const status = text(r.status);
  const v = r.validation ? rec(r.validation) : null;
  const c = r.closing ? rec(r.closing) : null;
  const rc = r.reception ? rec(r.reception) : null;
  return {
    id: text(r.id), number: text(r.number), status: ((TRANSFER_STATUSES as readonly string[]).includes(status) ? status : 'pending') as TransferStatus,
    fromId: text(r.from_deposit_id), fromName: text(r.from_name), toId: text(r.to_deposit_id), toName: text(r.to_name), note: text(r.note), createdAt: text(r.created_at),
    lines: rows(r.lines).map((l) => ({
      itemId: text(l.catalog_item_id), label: text(l.label), unit: text(l.unit), requested: num(l.requested), sent: numOrNull(l.sent), received: numOrNull(l.received),
      shortReason: text(l.short_reason),
      lots: rows(l.lots).map((x) => ({ lotId: text(x.stock_history_id), quantity: num(x.quantity), expiresAt: text(x.expiration_date), unitCost: text(x.unit_cost), batch: text(x.batch_number) })),
    })),
    validation: v ? { at: text(v.at), note: text(v.note) } : null,
    closing: c ? { at: text(c.at), reason: text(c.reason) } : null,
    reception: rc ? { at: text(rc.at), note: text(rc.note) } : null,
  };
}

export const transferBody = (i: TransferInput): Record<string, unknown> => ({
  from_deposit_id: Number(i.fromId), to_deposit_id: Number(i.toId), ...(i.note.trim() !== '' ? { note: i.note.trim() } : {}),
  lines: i.lines.map((l) => ({ catalog_item_id: Number(l.itemId), quantity: l.quantity })),
});

export const receiveBody = (lines: readonly ReceiveLineInput[], note: string): Record<string, unknown> => ({
  ...(note.trim() !== '' ? { note: note.trim() } : {}),
  lines: lines.map((l) => ({ catalog_item_id: Number(l.itemId), quantity: l.quantity, ...(l.reason.trim() !== '' ? { reason: l.reason.trim() } : {}) })),
});

export const apiTransfers = {
  list: async (status?: string): Promise<StoreTransfer[]> => rows((await healthClient.get<Row[]>('/store-transfers', { params: { per_page: 100, ...(status ? { status } : {}) } })).data).map(transferFrom),
  create: async (i: TransferInput, key: string): Promise<StoreTransfer> => transferFrom(rec((await healthClient.post<Row>('/store-transfers', transferBody(i), keyed(key))).data)),
  validate: async (id: string, note: string, key: string): Promise<StoreTransfer> => transferFrom(rec((await healthClient.post<Row>(`/store-transfers/${id}/validate`, note.trim() !== '' ? { note: note.trim() } : {}, keyed(key))).data)),
  reject: async (id: string, reason: string): Promise<StoreTransfer> => transferFrom(rec((await healthClient.post<Row>(`/store-transfers/${id}/reject`, { reason: reason.trim() })).data)),
  cancel: async (id: string, reason: string, key: string): Promise<StoreTransfer> => transferFrom(rec((await healthClient.post<Row>(`/store-transfers/${id}/cancel`, { reason: reason.trim() }, keyed(key))).data)),
  receive: async (id: string, lines: readonly ReceiveLineInput[], note: string, key: string): Promise<StoreTransfer> => transferFrom(rec((await healthClient.post<Row>(`/store-transfers/${id}/receive`, receiveBody(lines, note), keyed(key))).data)),
};

export interface RightsMember { userId: string; name: string; level: string; rights: StoreRightCode[]; base: StoreRightCode[] }
const rightsOnly = (v: unknown): StoreRightCode[] => (Array.isArray(v) ? v.map(text).filter((x): x is StoreRightCode => (STORE_RIGHTS as readonly string[]).includes(x)) : []);

export const rightsMemberFrom = (r: Row): RightsMember => ({ userId: text(r.user_id), name: text(r.name), level: text(r.level), rights: rightsOnly(r.rights), base: rightsOnly(r.base) });

/** Corps de l'enregistrement : seuls les droits fins (hors niveau) sont envoyés, membres « tous droits » exclus. */
export const rightsBody = (members: readonly { userId: string; rights: readonly string[] }[]): { members: { user_id: number; rights: string[] }[] } => ({
  members: members.map((m) => ({ user_id: Number(m.userId), rights: [...m.rights] })),
});

export const storeRightsApi = {
  mine: async (depositId: string): Promise<StoreRightCode[]> => rightsOnly((await healthClient.get<unknown>(`/stock-deposits/${encodeURIComponent(depositId)}/my-rights`)).data),
  list: async (depositId: string): Promise<RightsMember[]> => rows((await healthClient.get<Row[]>(`/stock-deposits/${encodeURIComponent(depositId)}/rights`)).data).map(rightsMemberFrom),
  replace: async (depositId: string, members: readonly { userId: string; rights: readonly string[] }[]): Promise<RightsMember[]> =>
    rows((await healthClient.put<Row[]>(`/stock-deposits/${encodeURIComponent(depositId)}/rights`, rightsBody(members))).data).map(rightsMemberFrom),
};
