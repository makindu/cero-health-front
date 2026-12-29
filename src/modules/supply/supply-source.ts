import { referenceFromApi } from '../_shared/reference-data';
import { supplyApi } from './supply-api';
import { supply } from './supply-service';

/** Approvisionnement : l'API réelle quand elle est configurée, sinon le service local. */
export const supplySource: typeof supply = referenceFromApi() ? (supplyApi as unknown as typeof supply) : supply;
