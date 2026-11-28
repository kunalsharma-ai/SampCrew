import type { MongoMigration } from '../migrator';

/**
 * API & Integrations moves to each Super Workspace (28 November 2026).
 *
 * Existing company connections (Slack channels connected from Settings > Integrations) keep working unchanged: they
 * get the new fields with safe defaults (no extra settings, nothing shared with HR or Employee Workspace) and appear
 * in the new API & Integrations page. The installation-wide services the Console sets up (SampCrew's own email
 * fallback, push, virus scanning, backups, billing gateways) stay where they are.
 *
 * The new collections (master catalogue, plan rules, per-company access) are created by syncCollections and start
 * empty, which means "everything as before": plans with advanced integrations offer every provider, other plans the
 * basic ones. Safe to run again.
 */
export const m0260IntegrationHub: MongoMigration = {
  name: '0260_integration_hub',
  up: async (db) => {
    const c = db.collection('integration_connections');
    await c.updateMany({ settings: { $exists: false } }, { $set: { settings: {} } });
    await c.updateMany({ secret_hints: { $exists: false } }, { $set: { secret_hints: {} } });
    await c.updateMany({ share: { $exists: false } }, { $set: { share: { hr: 'off', hrWorkspaceIds: null, employee: 'off' } } });
    // Slack connections made before this kept only the last characters of the address in display.webhook.
    const slack = await c.find({ provider: 'slack', 'display.webhook': { $type: 'string' } }, { projection: { display: 1, secret_hints: 1 } }).toArray();
    for (const s of slack) {
      if ((s.secret_hints as Record<string, unknown> | undefined)?.webhookUrl) continue;
      await c.updateOne({ _id: s._id }, { $set: { 'secret_hints.webhookUrl': (s.display as { webhook: string }).webhook } });
    }
    await db.collection('integration_logs').updateMany({ metered: { $exists: false } }, { $set: { metered: false } });
  },
};
