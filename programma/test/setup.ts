import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';
const e = env as any;
await applyD1Migrations(e.DB, e.MIGRATIONS);
beforeEach(async () => {
  await e.DB.exec('DROP TRIGGER IF EXISTS revisions_no_delete');
  await e.DB.batch(['entries', 'revisions', 'intakes', 'usage', 'devices', 'settings', 'reading', 'pushes'].map((t) => e.DB.prepare(`DELETE FROM ${t}`)));
  await e.DB.exec("CREATE TRIGGER revisions_no_delete BEFORE DELETE ON revisions BEGIN SELECT RAISE(ABORT, 'no'); END;");
});
