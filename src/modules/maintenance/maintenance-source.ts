import { referenceFromApi } from '../_shared/reference-data';
import { maintenanceApi } from './maintenance-api';
import { maintenance } from './maintenance-service';

/** Maintenance : l'API réelle quand elle est configurée, sinon le service local (démo hors ligne). Mêmes méthodes, mêmes formes. */
export const maintenanceSource: typeof maintenance = referenceFromApi() ? maintenanceApi : maintenance;
