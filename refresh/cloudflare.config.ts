import { bindings, defineConfig, triggers } from 'cf/config';

// Downloads CelesTrak's files once a day. It has no public address.
export default defineConfig({
  worker: {
    name: 'sky-refresh', compatibilityDate: '2026-12-17', entrypoint: './index.js', workersDev: false,
    triggers: [triggers.scheduled({ schedule: '17 5 * * *' })],
    env: { CATALOGUES: bindings.kv({ id: '26c0a16ecd4947b2bf8975bb0773346e' }) },
  },
});
