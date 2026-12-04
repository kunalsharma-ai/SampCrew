import type { Db } from 'mongodb';
import { DEFAULT_OFFER_BODY_0560, DEFAULT_OFFER_TEMPLATE } from '@crew/contracts';
import type { MongoMigration } from '../migrator';

/**
 * Offer letters sent with the welcome email (4 December 2026, Kunal).
 *
 * - offer_letter_templates gets clauses and design (letterhead PDF, header and footer pictures, footer line, margins);
 *   offer_letters gets salary, clauses and sends. All start empty (defaults from the schema sync).
 * - The "Standard offer letter" still holding the 0560 wording, unchanged by the company, gets the new standard wording
 *   (bold details, {{clauses}}, Annexure A with {{salary_table}}) and the standard clauses. A template the company
 *   changed is left exactly as it is. Letters keep their own wording. Safe to run again.
 */
export const m0600OfferLetterSend: MongoMigration = {
  name: '0600_offer_letter_send',
  up: async (db: Db) => {
    const templates = db.collection('offer_letter_templates');
    await templates.updateMany({ clauses: { $exists: false } }, { $set: { clauses: [] } });
    await templates.updateMany({ design: { $exists: false } }, { $set: { design: {} } });
    await templates.updateMany(
      { name: DEFAULT_OFFER_TEMPLATE.name, body: DEFAULT_OFFER_BODY_0560 },
      { $set: { body: DEFAULT_OFFER_TEMPLATE.body, clauses: DEFAULT_OFFER_TEMPLATE.clauses.map((c) => ({ ...c })), updated_at: new Date() } },
    );
    const letters = db.collection('offer_letters');
    for (const k of ['salary', 'clauses', 'sends']) await letters.updateMany({ [k]: { $exists: false } }, { $set: { [k]: [] } });
  },
};
