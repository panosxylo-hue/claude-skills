import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';
import { pack } from './scripts/pack.mjs';

pack();

export default defineConfig(async () => ({
  plugins: [cloudflareTest({
    remoteBindings: false,
    wrangler: { configPath: './wrangler.jsonc' },
    miniflare: {
      bindings: {
        MIGRATIONS: await readD1Migrations('migrations'),
        // Σβήνει ό,τι έχει το .dev.vars, ώστε οι δοκιμές να μην εξαρτώνται από τον υπολογιστή.
        DEV_EMAIL: '', ANTHROPIC_API_KEY: '', ANTHROPIC_BASE_URL: '',
        TEAM_DOMAIN: 'test.cloudflareaccess.com', ACCESS_AUD: 'aud-test', OWNER_EMAIL: 'owner@example.com', MEMBER_EMAILS: 'mama@example.com',
      },
    },
  })],
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'] },
}));
