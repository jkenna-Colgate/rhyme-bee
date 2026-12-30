/// <reference types="vite/client" />

/** The built Rhyme Index's content-addressed filename, baked in by `vite.config.ts` from the index manifest. */
declare const __INDEX_ARTIFACT__: string;

/** Origin of the deploy whose build wrote the share pages. Only the dev server reads it. */
declare const __SHARE_ORIGIN__: string;

declare const __INDEX_HASH__: string;
