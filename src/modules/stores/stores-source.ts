import { referenceFromApi } from '../_shared/reference-data';
import { storesApi } from './stores-api';
import { stores } from './store-service';

/**
 * Magasins : sur l'API réelle, seules les fonctions du lot B existent (fournisseurs, motifs) ; les autres écrans du service local
 * (transferts, inventaires, magasins) ne sont pas affichés tant que l'API ne les couvre pas.
 */
export const storesSource: typeof stores = referenceFromApi() ? { ...stores, ...storesApi } : stores;
