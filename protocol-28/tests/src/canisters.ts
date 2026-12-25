import type { IDL } from '@icp-sdk/core/candid';
import {
  billingIdlFactory,
  computeIdlFactory,
  databaseIdlFactory,
  identityIdlFactory,
  storageIdlFactory,
} from '../../../lemniskit/sdk/src/canisters/idl';

export const CANISTERS = ['identity', 'compute', 'storage', 'database', 'billing'] as const;
export type CanisterName = (typeof CANISTERS)[number];

/** The bindings the SDK ships. Using them here also proves they match the canisters. */
export const IDL_FACTORIES: Record<CanisterName, IDL.InterfaceFactory> = {
  identity: identityIdlFactory,
  compute: computeIdlFactory,
  storage: storageIdlFactory,
  database: databaseIdlFactory,
  billing: billingIdlFactory,
};
