import { useQuery } from '@tanstack/react-query';
import { env } from '@/core/config/env';
import { getAccessToken } from '@/core/auth/cero-id';
import { queryKeys } from '@/core/api/query-client';

/** Fiche de l'établissement telle que CERO ID la fournit (lecture seule). */
export interface FacilityProfile {
  id: number;
  name: string;
  description: string;
  category: string;
  phone: string;
  mail: string;
  address: string;
  website: string;
  rccm: string;
  nationalId: string;
  taxNumber: string;
  authorization: string;
  facebook: string;
  instagram: string;
  linkedin: string;
  status: string;
  /** Mode démo uniquement : logo choisi par l'utilisateur, conservé sur l'appareil (image en base64). */
  logo?: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function profileFrom(raw: Record<string, unknown>): FacilityProfile {
  return {
    id: Number(raw.id ?? 0),
    name: str(raw.name),
    description: str(raw.description),
    category: str(raw.category),
    phone: str(raw.phone),
    mail: str(raw.mail),
    address: str(raw.adresse),
    website: str(raw.website),
    rccm: str(raw.rccm),
    nationalId: str(raw.national_identification),
    taxNumber: str(raw.num_impot),
    authorization: str(raw.autorisation_fct),
    facebook: str(raw.facebook),
    instagram: str(raw.instagram),
    linkedin: str(raw.linkdin),
    status: str(raw.status),
  };
}

/** Adresse publique du logo (le Core le sert sans authentification). */
export function logoUrl(facilityId: number | string | null | undefined, base: string | null = env.api.idCore ?? null): string | null {
  const id = Number(facilityId);
  if (!base || !Number.isInteger(id) || id <= 0) return null;
  return `${base.replace(/\/+$/, '')}/api/v1/enterprise-logos/${id}`;
}

export async function fetchFacilityProfile(facilityId: number): Promise<FacilityProfile> {
  const base = (env.api.idCore ?? '').replace(/\/+$/, '');
  const token = getAccessToken();
  const res = await fetch(`${base}/api/v1/auth/enterprise?enterprise_id=${facilityId}`, {
    headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) throw new Error(String(res.status));
  const body = (await res.json()) as { data?: Record<string, unknown> };
  return profileFrom(body.data ?? {});
}

// ---------------------------------------------------------------------------------------------------------------
// Mode local (démo hors ligne) : pas de CERO ID, la fiche de la structure à présenter se saisit sur l'appareil.
// Elle alimente l'écran Administration et les documents imprimés, comme la fiche CERO ID en mode connecté.
// ---------------------------------------------------------------------------------------------------------------
export const LOCAL_FACILITY_ID = 1;
const LOCAL_PROFILE_KEY = 'cero-health.local.facility-profile';
export const LOCAL_PROFILE_QUERY_KEY = ['local', 'facility-profile'] as const;

export const EMPTY_LOCAL_PROFILE: FacilityProfile = {
  id: LOCAL_FACILITY_ID,
  name: '',
  description: '',
  category: '',
  phone: '',
  mail: '',
  address: '',
  website: '',
  rccm: '',
  nationalId: '',
  taxNumber: '',
  authorization: '',
  facebook: '',
  instagram: '',
  linkedin: '',
  status: '',
};

export function readLocalProfile(): FacilityProfile {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    if (!raw) return EMPTY_LOCAL_PROFILE;
    const saved = JSON.parse(raw) as Partial<FacilityProfile>;
    return { ...EMPTY_LOCAL_PROFILE, ...saved, id: LOCAL_FACILITY_ID };
  } catch {
    return EMPTY_LOCAL_PROFILE;
  }
}

/** Lève une erreur si le stockage est plein : l'appelant l'annonce à l'utilisateur. */
export function saveLocalProfile(profile: FacilityProfile): void {
  localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify({ ...profile, id: LOCAL_FACILITY_ID }));
}

export function useFacilityProfile(facilityId: number | undefined) {
  const local = env.localMode;
  // La clé suit l'établissement demandé (celui de l'en-tête), pas un état annexe : changer d'établissement change la clé.
  return useQuery({
    queryKey: local ? LOCAL_PROFILE_QUERY_KEY : queryKeys.scoped(facilityId ? String(facilityId) : null, 'reference', 'facility-profile', facilityId ?? 0),
    queryFn: () => (local ? Promise.resolve(readLocalProfile()) : fetchFacilityProfile(facilityId as number)),
    enabled: local || Boolean(facilityId && env.api.idCore),
    staleTime: local ? Infinity : 60_000,
  });
}
