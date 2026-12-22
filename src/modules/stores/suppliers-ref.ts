import { defineCollection } from '@/core/local/unit-of-work';
import type { Supplier } from './store-rules';

/** Fournisseurs de la démo (collection locale partagée par les magasins et la pharmacie). En mode connecté : ceux d'UZISHA, jamais dupliqués. */
export const suppliersRef = defineCollection<Supplier>('health-suppliers-local');
