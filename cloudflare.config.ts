import { defineConfig } from 'cf/config';

// No entrypoint: Cloudflare serves the built files directly, which is free and unmetered.
export default defineConfig({
  worker: { name: 'orbital-neighborhoods', compatibilityDate: '2026-12-17' },
});
