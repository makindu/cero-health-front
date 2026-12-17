import { defineCollection } from '@/core/local/unit-of-work';
import type { Administration } from './care-rules';
import type { ActOrder } from './act-rules';

export const CARE_COLLECTION = 'health-care-administrations-local';
export const administrationRef = defineCollection<Administration>(CARE_COLLECTION);

export const ACT_COLLECTION = 'health-care-act-orders-local';
export const actOrdersRef = defineCollection<ActOrder>(ACT_COLLECTION);
