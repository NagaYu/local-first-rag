import type { CreateLocalIndexOptions, LocalIndex } from '../../src/types.js';

declare global {
  interface Window {
    createLocalIndex: (options: CreateLocalIndexOptions) => Promise<LocalIndex>;
    __ready?: boolean;
  }
}
