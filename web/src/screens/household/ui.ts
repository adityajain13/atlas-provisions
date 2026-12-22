import { type Household, type Store } from '@provisions/shared';

export type Update = (fn: (prev: Household) => Household) => void;

export const ERROR_TEXT = 'text-warnLight';

export type StoresUpdate = (fn: (stores: Store[]) => Store[]) => void;
