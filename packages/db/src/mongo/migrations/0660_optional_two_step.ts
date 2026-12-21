import type { MongoMigration } from '../migrator';

/**
 * Optional two-step sign-in (21 December 2026, Kunal: "remove this authenticator for initial level, give me option so
 * I can add this into setting").
 *
 * - platform_admins.two_step_login and users.two_step_login (new, optional, default false): set only when the person
 *   turns two-step sign-in on in Console > Settings or Settings > Security. Sign-in asks for the authenticator code
 *   only then. Old enrolments from when the authenticator was mandatory (mfa_enabled alone) are not asked for.
 * Nothing existing is rewritten or deleted. Safe to run again.
 */
export const m0660OptionalTwoStep: MongoMigration = {
  name: '0660_optional_two_step',
  up: async () => {
    // Schema only: the validators come from the schema sync.
  },
};
