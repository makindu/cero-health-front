import { Building2, ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Skeleton } from '@/components/feedback/spinner';
import { useToast } from '@/components/feedback/toast';
import { Input, Textarea } from '@/components/forms/controls';
import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/core/auth/cero-id';
import { env } from '@/core/config/env';
import { DescriptionList, DetailSection } from '../_shared/detail-view';
import { LOCAL_PROFILE_QUERY_KEY, logoUrl, saveLocalProfile, useFacilityProfile, type FacilityProfile } from './facility-api';

/** Fiche de l'établissement actif — lecture seule : toute modification se fait dans CERO ID. */
function FacilityView() {
  const { t } = useTranslation('administration');
  const { activeFacility } = useAuth();
  const profile = useFacilityProfile(activeFacility?.id);
  const [failedLogo, setFailedLogo] = useState<number | null>(null);
  const logo = logoUrl(activeFacility?.id);
  // Jamais la fiche d'un autre établissement : on ignore une réponse qui ne correspond pas à l'établissement actif.
  const p = profile.data && profile.data.id === activeFacility?.id ? profile.data : undefined;
  const name = p?.name || activeFacility?.name || '';

  return (
    <Card title={t('facility.viewTitle')} description={t('facility.viewDescription')}>
      <div className="mb-5 flex items-center gap-4">
        {logo && failedLogo !== activeFacility?.id ? (
          <img
            key={activeFacility?.id}
            src={logo}
            alt={t('facility.logoAlt', { name })}
            className="h-20 w-20 rounded-md border border-border bg-white object-contain p-1"
            onError={() => setFailedLogo(activeFacility?.id ?? null)}
          />
        ) : (
          <span className="flex h-20 w-20 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground" aria-hidden>
            <Building2 className="h-8 w-8" />
          </span>
        )}
        <div>
          <p className="text-lg font-semibold text-foreground">{name}</p>
          {p?.category ? <p className="text-sm text-muted-foreground">{p.category}</p> : null}
        </div>
      </div>

      {profile.isLoading || (profile.isFetching && !p) ? (
        <Skeleton className="h-32 w-full" />
      ) : p ? (
        <div className="space-y-5">
          {p.description ? <p className="text-sm text-foreground">{p.description}</p> : null}
          <DetailSection title={t('facility.contact')}>
            <DescriptionList
              items={[
                { label: t('facility.phone'), value: p.phone },
                { label: t('facility.email'), value: p.mail },
                { label: t('facility.address'), value: p.address },
                { label: t('facility.website'), value: p.website },
              ]}
            />
          </DetailSection>
          <DetailSection title={t('facility.legal')}>
            <DescriptionList
              items={[
                { label: t('facility.rccm'), value: p.rccm },
                { label: t('facility.nationalId'), value: p.nationalId },
                { label: t('facility.taxNumber'), value: p.taxNumber },
                { label: t('facility.authorization'), value: p.authorization },
              ]}
            />
          </DetailSection>
          {p.facebook || p.instagram || p.linkedin ? (
            <DetailSection title={t('facility.social')}>
              <DescriptionList
                items={[
                  { label: 'Facebook', value: p.facebook },
                  { label: 'Instagram', value: p.instagram },
                  { label: 'LinkedIn', value: p.linkedin },
                ]}
              />
            </DetailSection>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('facility.unavailable')}</p>
      )}
      <p className="mt-5 text-xs text-muted-foreground">{t('facility.managedByIdCore')}</p>
    </Card>
  );
}

/** Version connectée : fiche CERO ID en lecture seule. Version démo hors ligne : fiche modifiable, conservée sur l'appareil. */
export function FacilityForm() {
  return env.localMode ? <LocalFacilityForm /> : <FacilityView />;
}

const TEXT_FIELDS = ['name', 'category', 'phone', 'mail', 'address', 'website', 'rccm', 'nationalId', 'taxNumber', 'authorization'] as const;
type TextField = (typeof TEXT_FIELDS)[number];

/** Réduit le logo (côté le plus long : 320 px) pour qu'il tienne dans le stockage de l'appareil et reste net à l'impression. */
async function shrinkImage(file: File, max = 320): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image'));
      el.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function LocalFacilityForm() {
  const { t } = useTranslation('administration');
  const toast = useToast();
  const queryClient = useQueryClient();
  const profile = useFacilityProfile(undefined);
  const [draft, setDraft] = useState<FacilityProfile | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const value: FacilityProfile | undefined = draft ?? profile.data;

  if (!value) return <Skeleton className="h-64 w-full" />;

  const change = (patch: Partial<FacilityProfile>) => setDraft({ ...value, ...patch });
  const label: Record<TextField, string> = {
    name: t('facility.local.name', { defaultValue: "Nom de l'établissement" }),
    category: t('facility.local.category', { defaultValue: 'Catégorie' }),
    phone: t('facility.phone'),
    mail: t('facility.email'),
    address: t('facility.address'),
    website: t('facility.website'),
    rccm: t('facility.rccm'),
    nationalId: t('facility.nationalId'),
    taxNumber: t('facility.taxNumber'),
    authorization: t('facility.authorization'),
  };

  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    try {
      change({ logo: await shrinkImage(file) });
    } catch {
      toast({ tone: 'danger', title: t('facility.local.logoInvalid', { defaultValue: "Ce fichier n'est pas une image lisible." }) });
    }
  };

  const save = () => {
    try {
      saveLocalProfile(value);
    } catch {
      toast({ tone: 'danger', title: t('facility.local.failed', { defaultValue: 'Enregistrement impossible : espace de stockage plein.' }) });
      return;
    }
    queryClient.setQueryData(LOCAL_PROFILE_QUERY_KEY, value);
    setDraft(null);
    toast({ tone: 'success', title: t('facility.local.saved', { defaultValue: 'Profil enregistré' }) });
  };

  return (
    <Card
      title={t('facility.local.title', { defaultValue: "Profil de l'établissement (démo)" })}
      description={t('facility.local.description', { defaultValue: "Saisissez les informations de la structure à présenter : elles apparaissent sur les documents imprimés. Elles restent sur cet appareil." })}
    >
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex flex-wrap items-center gap-4">
          {value.logo ? (
            <img src={value.logo} alt={t('facility.logoAlt', { name: value.name })} className="h-20 w-20 rounded-md border border-border bg-white object-contain p-1" />
          ) : (
            <span className="flex h-20 w-20 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground" aria-hidden>
              <Building2 className="h-8 w-8" />
            </span>
          )}
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{t('facility.local.logo', { defaultValue: 'Logo' })}</p>
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="sr-only" onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
              <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                <ImagePlus aria-hidden className="size-4" />
                {t('facility.local.logoChoose', { defaultValue: 'Choisir un logo' })}
              </Button>
              {value.logo ? (
                <Button type="button" size="sm" variant="outline" onClick={() => change({ logo: '' })}>
                  <Trash2 aria-hidden className="size-4" />
                  {t('facility.local.logoRemove', { defaultValue: 'Retirer le logo' })}
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{t('facility.local.logoHint', { defaultValue: "Image PNG ou JPEG. Elle est réduite pour tenir sur l'appareil." })}</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {TEXT_FIELDS.map((key) => (
            <FormField key={key} label={label[key]}>
              {(p) => <Input {...p} value={value[key]} onChange={(e) => change({ [key]: e.target.value } as Partial<FacilityProfile>)} />}
            </FormField>
          ))}
        </div>
        <FormField label={t('facility.local.about', { defaultValue: 'Description' })}>
          {(p) => <Textarea {...p} value={value.description} onChange={(e) => change({ description: e.target.value })} />}
        </FormField>

        <div className="flex justify-end">
          <Button type="submit" disabled={draft === null}>{t('facility.local.save', { defaultValue: 'Enregistrer' })}</Button>
        </div>
      </form>
    </Card>
  );
}
