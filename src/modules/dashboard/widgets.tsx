import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { env } from '@/core/config/env';
import { PERMISSIONS } from '@/core/permissions/permissions';
import { referenceFromApi, serverFeatures } from '../_shared/reference-data';

/** Ce que chaque module a besoin de savoir pour décider s'il s'affiche pour l'utilisateur connecté. */
export interface WidgetContext {
  can: (permission: string) => boolean;
  /** Le médecin a sa propre file : les listes générales feraient double emploi. */
  doctorDesk: boolean;
  /** L'infirmier a sa file de triage complète avec ses actions. */
  nurseDesk: boolean;
  /** Le responsable hospitalisation : lits et admissions, aucune donnée financière (voir desks.ts). */
  wardDesk: boolean;
}

export interface DashboardWidget {
  id: string;
  /** Pleine largeur de la grille, ou une colonne. */
  span: 'full' | 'column';
  /** Hauteur réservée pendant le chargement (évite que la page saute). */
  minHeight: string;
  /** Un module n'apparaît que si l'utilisateur y a droit ET que sa source de données existe dans le mode actuel. */
  available: (c: WidgetContext) => boolean;
  Component: LazyExoticComponent<ComponentType>;
}

const named = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));

const storesLocal = (): boolean => env.localMode && !referenceFromApi();
// Démo locale (grand livre local) ou API (lecture du serveur) : les trois blocs financiers existent dans les deux modes.
const financeAvailable = (): boolean => serverFeatures();
const TILE_PERMISSIONS = [PERMISSIONS.appointments.view, PERMISSIONS.nursing.view, PERMISSIONS.hospitalization.view, PERMISSIONS.laboratory.view, PERMISSIONS.pharmacy.view, PERMISSIONS.billing.view];

/**
 * Registre des modules du tableau de bord, dans l'ordre d'affichage. Ajouter un module = ajouter une ligne ici :
 * son code (import dynamique) et ses données ne sont chargés que si l'utilisateur y a droit et qu'il approche de l'écran.
 */
export const DASHBOARD_WIDGETS: readonly DashboardWidget[] = [
  { id: 'doctorQueue', span: 'full', minHeight: 'h-40', available: (c) => c.doctorDesk, Component: named(() => import('./DoctorQueue'), 'DoctorQueue') },
  { id: 'nurseQueue', span: 'full', minHeight: 'h-40', available: (c) => c.nurseDesk, Component: named(() => import('./NurseQueue'), 'NurseQueue') },
  // Responsable hospitalisation : patients à admettre, lits en maintenance, occupation et sorties.
  { id: 'awaitingAdmission', span: 'full', minHeight: 'h-40', available: (c) => serverFeatures() && c.can(PERMISSIONS.hospitalization.assignBed), Component: named(() => import('./HospitalWidgets'), 'AwaitingAdmission') },
  { id: 'labPipeline', span: 'full', minHeight: 'h-24', available: (c) => serverFeatures() && c.can(PERMISSIONS.laboratory.view), Component: named(() => import('./LabWidgets'), 'LabPipeline') },
  { id: 'cashClosure', span: 'full', minHeight: 'h-24', available: (c) => !c.wardDesk && serverFeatures() && c.can(PERMISSIONS.billing.pay), Component: named(() => import('../billing/CashClosureCard'), 'CashClosureCard') },
  { id: 'treasury', span: 'full', minHeight: 'h-32', available: (c) => !c.wardDesk && serverFeatures() && (c.can(PERMISSIONS.treasury.manage) || c.can(PERMISSIONS.billing.pay)), Component: lazy(() => import('./TreasuryWidget')) },
  { id: 'stats', span: 'full', minHeight: 'h-24', available: (c) => TILE_PERMISSIONS.some((p) => c.can(p)), Component: lazy(() => import('./StatTiles')) },
  { id: 'bedsMaintenance', span: 'column', minHeight: 'h-40', available: (c) => serverFeatures() && c.can(PERMISSIONS.hospitalization.assignBed), Component: named(() => import('./HospitalWidgets'), 'BedsInMaintenance') },
  { id: 'bedOccupancy', span: 'column', minHeight: 'h-40', available: (c) => serverFeatures() && c.can(PERMISSIONS.hospitalization.assignBed), Component: named(() => import('./HospitalWidgets'), 'BedOccupancy') },
  // Données financières : jamais pour le responsable hospitalisation, même s'il a un droit de lecture sur la facturation.
  { id: 'unpaid', span: 'column', minHeight: 'h-40', available: (c) => !c.wardDesk && financeAvailable() && (c.can(PERMISSIONS.billing.pay) || c.can(PERMISSIONS.billing.view)), Component: named(() => import('./CashWidgets'), 'UnpaidInvoices') },
  { id: 'insurers', span: 'column', minHeight: 'h-40', available: (c) => !c.wardDesk && financeAvailable() && c.can(PERMISSIONS.insurance.finance), Component: named(() => import('./CashWidgets'), 'InsurerReceivables') },
  { id: 'cashToday', span: 'column', minHeight: 'h-40', available: (c) => !c.wardDesk && financeAvailable() && c.can(PERMISSIONS.cash.view), Component: named(() => import('./CashWidgets'), 'CashToday') },
  { id: 'labQueue', span: 'column', minHeight: 'h-40', available: (c) => serverFeatures() && c.can(PERMISSIONS.laboratory.view), Component: named(() => import('./LabWidgets'), 'LabQueue') },
  { id: 'appointments', span: 'column', minHeight: 'h-40', available: (c) => !c.doctorDesk && c.can(PERMISSIONS.appointments.view), Component: named(() => import('./MiniLists'), 'UpcomingAppointments') },
  { id: 'waiting', span: 'column', minHeight: 'h-40', available: (c) => !c.doctorDesk && !c.nurseDesk && !c.wardDesk && c.can(PERMISSIONS.nursing.view), Component: named(() => import('./MiniLists'), 'WaitingQueue') },
  { id: 'expiry', span: 'column', minHeight: 'h-40', available: (c) => serverFeatures() && (c.can(PERMISSIONS.stores.view) || c.can(PERMISSIONS.pharmacy.view)), Component: lazy(() => import('./ExpiryWatch')) },
  { id: 'storesTodo', span: 'column', minHeight: 'h-32', available: (c) => (referenceFromApi() ? serverFeatures() && (c.can(PERMISSIONS.supply.check) || c.can(PERMISSIONS.supply.approve) || c.can(PERMISSIONS.supply.receive)) : storesLocal() && c.can(PERMISSIONS.stores.view)), Component: lazy(() => import('./StoresTodo')) },
];
