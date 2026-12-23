import type { MongoMigration } from '../migrator';

/**
 * SampConnect in place of SampCrew Chat (23 December 2026, Kunal: "completely replace this existing chat system with
 * the actual SampConnect application").
 *
 * - sam_connect_orgs, sam_connect_people, sam_connect_events (new, platform): provisioning state and history. Their
 *   indexes come from the schema sync. Companies get their row from the API's provisioning worker once SampConnect is
 *   set up in Console > Integrations, so nothing is filled in here.
 * - platform_integrations.key gains 'sam_connect'.
 * Nothing existing changes. SampCrew Chat's conversations and messages (chat_conversations, chat_messages,
 * chat_members, comm_files) are kept as they are and stay readable; the API only stops new messages for a company once
 * its SampConnect accounts are ready. Safe to run again.
 */
export const m0670SamConnect: MongoMigration = {
  name: '0670_sam_connect',
  up: async () => {
    // Schema only: the collections, validators and indexes come from the schema sync.
  },
};
