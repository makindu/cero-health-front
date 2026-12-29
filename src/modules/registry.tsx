import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Registre des pages de module : identifiant de navigation → page chargée à la demande.
 * Un module sans entrée ici retombe sur `ModulePlaceholderPage` (filet de sécurité).
 */
export const MODULE_PAGES: Record<string, LazyExoticComponent<ComponentType>> = {
  dashboard: lazy(() => import('@/modules/dashboard/DashboardPage')),
  patientFlowBoard: lazy(() => import('@/modules/patientFlow/PatientFlowPage')),
  patients: lazy(() => import('@/modules/patients/PatientsPage')),
  socialCases: lazy(() => import('@/modules/socialCases/SocialCasesPage')),
  appointments: lazy(() => import('@/modules/appointments/AppointmentsPage')),
  medicalRecords: lazy(() => import('@/modules/medicalRecords/MedicalRecordsPage')),
  consultations: lazy(() => import('@/modules/consultations/ConsultationsPage')),
  nursing: lazy(() => import('@/modules/nursing/NursingPage')),
  prescriptions: lazy(() => import('@/modules/prescriptions/PrescriptionsPage')),
  pharmacy: lazy(() => import('@/modules/pharmacy/PharmacyPage')),
  laboratory: lazy(() => import('@/modules/laboratory/LaboratoryPage')),
  hospitalization: lazy(() => import('@/modules/hospitalization/HospitalizationPage')),
  billing: lazy(() => import('@/modules/billing/BillingPage')),
  insurance: lazy(() => import('@/modules/insurance/InsurancePage')),
  cash: lazy(() => import('@/modules/cash/CashPage')),
  expenses: lazy(() => import('@/modules/expenses/ExpensesPage')),
  stores: lazy(() => import('@/modules/stores/StoresPage')),
  supply: lazy(() => import('@/modules/supply/SupplyPage')),
  catalogs: lazy(() => import('@/modules/catalogs/CatalogsPage')),
  maintenance: lazy(() => import('@/modules/maintenance/MaintenancePage')),
  activity: lazy(() => import('@/modules/activity/ActivityPage')),
  reports: lazy(() => import('@/modules/reports/ReportsPage')),
  administration: lazy(() => import('@/modules/administration/AdministrationPage')),
  audit: lazy(() => import('@/modules/audit/AuditPage')),
};
