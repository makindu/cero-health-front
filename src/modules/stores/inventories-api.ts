import { healthClient } from '@/core/api';

/** Inventaires de magasin sur l'API HEALTH : comptage (brouillon) → soumission → validation (ajustement du stock). */
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const rec = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(rec) : []);
const keyed = (key: string): { headers: Record<string, string> } => ({ headers: { 'Idempotency-Key': key } });

export const INVENTORY_STATUSES = ['counting', 'submitted', 'validated', 'cancelled'] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export interface InventoryLine { id: string; itemId: string; label: string; unit: string; batch: string; expiresAt: string; expected: number; counted: number | null; reason: string; found: boolean }
export interface StoreInventory {
  id: string; number: string; status: InventoryStatus; depositId: string; depositName: string; note: string; createdAt: string; lines: InventoryLine[];
  validation: { at: string; note: string } | null; cancellation: { at: string; reason: string } | null;
}
export interface CountDraft { lineId: string; counted: string; reason: string }
export interface FoundDraft { itemId: string; batch: string; expiresAt: string; counted: number; reason: string }

export function inventoryFrom(r: Row): StoreInventory {
  const status = text(r.status);
  const v = r.validation ? rec(r.validation) : null;
  const c = r.cancellation ? rec(r.cancellation) : null;
  return {
    id: text(r.id), number: text(r.number), status: ((INVENTORY_STATUSES as readonly string[]).includes(status) ? status : 'counting') as InventoryStatus,
    depositId: text(r.deposit_id), depositName: text(r.deposit_name), note: text(r.note), createdAt: text(r.created_at),
    lines: rows(r.lines).map((l) => ({
      id: text(l.id), itemId: text(l.catalog_item_id), label: text(l.label), unit: text(l.unit), batch: text(l.batch_number), expiresAt: text(l.expiration_date),
      expected: num(l.expected), counted: l.counted === null || l.counted === undefined ? null : num(l.counted), reason: text(l.reason), found: l.found === true,
    })),
    validation: v ? { at: text(v.at), note: text(v.note) } : null,
    cancellation: c ? { at: text(c.at), reason: text(c.reason) } : null,
  };
}

/** Écart d'une ligne (compté − attendu) ; null tant que la ligne n'est pas comptée. */
export const lineGap = (expected: number, counted: number | null): number | null => (counted === null ? null : counted - expected);

/** Corps du comptage : une quantité vide reste « non comptée » (null) ; les lots trouvés remplacent la liste précédente. */
export function countBody(counts: readonly CountDraft[], found: readonly FoundDraft[]): Record<string, unknown> {
  return {
    counts: counts.map((c) => ({ line_id: Number(c.lineId), counted: c.counted.trim() === '' ? null : Number(c.counted), ...(c.reason.trim() !== '' ? { reason: c.reason.trim() } : {}) })),
    added: found.map((f) => ({
      catalog_item_id: Number(f.itemId), counted: f.counted, reason: f.reason.trim(),
      ...(f.batch.trim() !== '' ? { batch_number: f.batch.trim() } : {}), ...(f.expiresAt !== '' ? { expiration_date: f.expiresAt } : {}),
    })),
  };
}

export const apiInventories = {
  list: async (status?: string): Promise<StoreInventory[]> => rows((await healthClient.get<Row[]>('/store-inventories', { params: { per_page: 100, ...(status ? { status } : {}) } })).data).map(inventoryFrom),
  open: async (depositId: string, note: string, key: string): Promise<StoreInventory> =>
    inventoryFrom(rec((await healthClient.post<Row>('/store-inventories', { deposit_id: Number(depositId), ...(note.trim() !== '' ? { note: note.trim() } : {}) }, keyed(key))).data)),
  saveCount: async (id: string, counts: readonly CountDraft[], found: readonly FoundDraft[]): Promise<StoreInventory> =>
    inventoryFrom(rec((await healthClient.put<Row>(`/store-inventories/${id}/count`, countBody(counts, found))).data)),
  submit: async (id: string, key: string): Promise<StoreInventory> => inventoryFrom(rec((await healthClient.post<Row>(`/store-inventories/${id}/submit`, {}, keyed(key))).data)),
  validate: async (id: string, note: string, key: string): Promise<StoreInventory> =>
    inventoryFrom(rec((await healthClient.post<Row>(`/store-inventories/${id}/validate`, note.trim() !== '' ? { note: note.trim() } : {}, keyed(key))).data)),
  cancel: async (id: string, reason: string, key: string): Promise<StoreInventory> =>
    inventoryFrom(rec((await healthClient.post<Row>(`/store-inventories/${id}/cancel`, { reason: reason.trim() }, keyed(key))).data)),
};
