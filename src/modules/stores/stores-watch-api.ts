import { healthClient } from '@/core/api';
import type { StoresWatch, WatchedLot } from './store-service';

type Expiry = StoresWatch['expiry'];

/** Forme renvoyée par GET /stock-watch/expiry (lots périmés ou qui périment dans les 90 jours, dépôts de l'utilisateur). */
interface ExpiryRow {
  expired: number;
  today: number;
  soon: number;
  truncated?: boolean;
  lots: Array<{
    stock_history_id: number;
    deposit_id: number;
    deposit_name: string | null;
    service_id: number;
    label: string | null;
    lot_number: string | null;
    quantity: number;
    expires_at: string;
    state: 'expired' | 'today' | 'soon';
  }>;
}

export const EXPIRY_WATCH_LIMIT = 6;

export const emptyExpiry = (): Expiry => ({ expired: 0, today: 0, soon: 0, lots: [] });

/** Fonction pure : met la réponse du serveur à la forme du bloc (identique à celle de la démo locale). */
export function expiryFrom(row: ExpiryRow): Expiry {
  const lots: WatchedLot[] = row.lots.map((l) => ({
    storeId: String(l.deposit_id),
    storeName: l.deposit_name ?? '',
    itemId: String(l.service_id),
    label: l.label ?? `#${l.service_id}`,
    lotNumber: l.lot_number ?? `#${l.stock_history_id}`,
    quantity: l.quantity,
    unit: '',
    expiresAt: l.expires_at,
    state: l.state,
  }));
  return { expired: row.expired, today: row.today, soon: row.soon, lots };
}

export const storesWatchApi = {
  async expiry(): Promise<Expiry> {
    const res = await healthClient.get<ExpiryRow>('/stock-watch/expiry', { params: { limit: EXPIRY_WATCH_LIMIT } });
    return expiryFrom(res.data);
  },
};
