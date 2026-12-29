import { referenceFromApi } from '../_shared/reference-data';
import { closuresApi } from './activity-api';
import { closures } from './closure-service';
import { results } from './result-service';
import { activityApi } from './activity-api';

/** Activité : l'API réelle quand elle est configurée, sinon les services locaux (mêmes méthodes, mêmes formes). */
export const closuresSource: typeof closures = referenceFromApi() ? { ...closures, ...closuresApi } : closures;
export const resultsSource: typeof results = referenceFromApi() ? { report: activityApi.result } : results;
