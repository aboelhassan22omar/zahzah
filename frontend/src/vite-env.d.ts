/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'true' = browser-only demo data. Anything else = live data through /api. */
  readonly VITE_DEMO_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
