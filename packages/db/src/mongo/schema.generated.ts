// Generated once from the PostgreSQL schema (packages/db/migrations 0001-0027) when SampCrew moved to MongoDB.
// It records each table's columns, defaults, enums, unique keys, foreign keys and indexes, so the MongoDB layer
// keeps the same data rules. PostgreSQL is going away: from now on this file is edited by hand, together with a
// new numbered migration in ./migrations.
import type { TableSpec } from './schema';

export const TABLES: Record<string, TableSpec> = {
  access_edit_revisions: {
    // Edit guard for the access editors (Workspace Permissions, level switches, HR Workspace switches for Employee
    // Workspace, Console switches): one counter per editor and target. A save names the revision it was opened at and
    // is refused when someone saved in between, instead of silently overwriting their change. Added by 0420.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      rev: {"default": 0, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "access_edit_revisions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "access_edit_revisions_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  access_sync_events: {
    // One row per change to what people may use (Console, Super Workspace or HR Workspace), written in the same
    // transaction as the change by the central access sync (apps/api/src/modules/access-sync). It is then delivered:
    // the affected HR Workspaces and people are worked out, their open screens are told to reload, the workspace's
    // access version goes up and an audit event names the workspaces reached. A failed delivery is retried with
    // back-off and shows as failed after the last try, never silently dropped. tenant_id null = a platform-wide change
    // (Console feature management, a plan), fanned out into one row per company. Added by 0420.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      // Audit actions written in the same transaction: what was changed.
      actions: {"default": {"json": []}, "required": true, "type": "string[]"},
      actor_label: {"type": "string"},
      actor_membership_id: {"type": "uuid"},
      // Who was reached: HR Workspaces (id, name), whether the central group was, and how many people.
      affected: {"default": {"json": {}}, "required": true, "type": "json"},
      attempts: {"default": 0, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      delivered_at: {"type": "timestamp"},
      hr_workspace_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      level: {"enum": ["console", "super", "hr", "employee", "system"], "required": true, "type": "string"},
      membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      next_attempt_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      parent_id: {"type": "uuid"},
      scope: {"enum": ["company", "hr_workspaces", "members"], "required": true, "type": "string"},
      status: {"default": "pending", "enum": ["pending", "delivered", "retrying", "failed"], "required": true, "type": "string"},
      // Settings collections the change wrote (workspace_modules, level_permissions, subscriptions ...).
      tables: {"default": {"json": []}, "required": true, "type": "string[]"},
      tenant_id: {"type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version: {"type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "access_sync_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "access_sync_events_tenant"},
      {"cols": [{"col": "status"}, {"col": "next_attempt_at"}], "name": "access_sync_events_due"},
    ],
    checks: [],
  },
  access_versions: {
    // A workspace's access version: goes up by one each time a change to what people may use is delivered. Phones
    // compare it every few seconds and reload their access when it moved. Added by 0420.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "access_versions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "access_versions_tenant"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  access_level_migrations: {
    // The move from the old built-in roles to the four access levels (Super, HR and Employee Workspace), one row per
    // person or setting changed: what it was before (kept for rollback) and what it became. Written once per tenant.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      after: {"default": {"json": {}}, "required": true, "type": "json"},
      before: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["membership", "approval_policy", "approval_step", "custom_field", "scim_group"], "required": true, "type": "string"},
      // Plain-language notes on access the old roles gave that the new level does not.
      notes: {"default": {"json": []}, "required": true, "type": "string[]"},
      rolled_back_at: {"type": "timestamp"},
      subject_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "access_level_migrations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "kind"}, {"col": "subject_id"}], "name": "access_level_migrations_subject"},
    ],
    checks: [],
  },
  addons: {
    // The add-on catalogue SAMPLEDGE sells on top of plans (Console > Billing > Add-ons).
    access: "shared", grants: ["select"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      feature_key: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_public: {"default": true, "required": true, "type": "bool"},
      key: {"required": true, "type": "string"},
      kind: {"enum": ["module", "limit"], "required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      plan_keys: {"default": {"json": []}, "required": true, "type": "string[]"},
      // [{ currency, monthly, annualPerMonth }]: price of one unit per month.
      prices: {"default": {"json": []}, "required": true, "type": "json"},
      unit_quantity: {"default": 1, "required": true, "type": "int"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "addons_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "addons_key_key"},
    ],
    fks: [],
    indexes: [],
    checks: [
      "CHECK ((unit_quantity >= 1))",
      "CHECK ((key ~ '^[a-z][a-z0-9_]*$'::text))",
    ],
  },
  backup_runs: {
    // Each database and file archive the backup service made (infra/deploy/scripts/backup.sh), for the Console's
    // System health page. Written by the backup job with the admin user; the API only reads it.
    access: "platform", grants: [],
    columns: {
      db_bytes: {"type": "int"},
      db_file: {"type": "string"},
      encrypted: {"default": false, "required": true, "type": "bool"},
      error: {"type": "string"},
      files_bytes: {"type": "int"},
      files_file: {"type": "string"},
      finished_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Copy to BACKUP_REMOTE: copied, failed, or off when no remote is set.
      offsite: {"default": "off", "enum": ["off", "copied", "failed"], "required": true, "type": "string"},
      offsite_error: {"type": "string"},
      started_at: {"required": true, "type": "timestamp"},
      status: {"enum": ["ok", "failed"], "required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "backup_runs_pkey", "primary": true},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "finished_at", "desc": true}], "name": "backup_runs_time"},
    ],
    checks: [],
  },
  billing_events: {
    // What happened to each subscription, for the revenue report (MRR movements, churn, trial conversion).
    access: "tenant", grants: ["select"],
    columns: {
      currency: {"type": "string"},
      detail: {"default": {"json": {}}, "required": true, "type": "json"},
      from_plan_key: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["new", "upgrade", "downgrade", "renewal", "cancelled", "reactivated", "trial_started", "trial_converted", "trial_expired", "addon_added", "addon_removed", "payment_received", "payment_failed", "locked", "unlocked"], "required": true, "type": "string"},
      // Change in monthly recurring revenue, in `currency`.
      mrr_delta: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      occurred_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      plan_key: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "billing_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "occurred_at", "desc": true}], "name": "billing_events_time"},
      {"cols": [{"col": "tenant_id"}, {"col": "occurred_at", "desc": true}], "name": "billing_events_tenant"},
    ],
    checks: [],
  },
  billing_notices: {
    // Reminders already sent (trial ending, invoice overdue, usage at 80% / 100%), so each is sent once.
    access: "tenant", grants: ["select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      kind: {"enum": ["trial_reminder", "trial_ended", "invoice_issued", "invoice_reminder", "payment_failed", "locked", "usage_80", "usage_100"], "required": true, "type": "string"},
      sent_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "billing_notices_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "billing_notices_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  billing_profiles: {
    // The workspace's billing details printed on its invoices.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      address_line1: {"required": true, "type": "string"},
      address_line2: {"type": "string"},
      city: {"required": true, "type": "string"},
      country_code: {"required": true, "type": "string"},
      email: {"required": true, "type": "citext"},
      gstin: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_name: {"required": true, "type": "string"},
      postal_code: {"required": true, "type": "string"},
      state_code: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "billing_profiles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "billing_profiles_tenant_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((gstin IS NULL) OR (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'::text)))",
      "CHECK ((country_code ~ '^[A-Z]{2}$'::text))",
    ],
  },
  billing_settings: {
    // How SAMPLEDGE bills (seller details, tax, payment terms, reminders, gateways per currency). One row, key 'default'.
    access: "platform", grants: [],
    columns: {
      key: {"required": true, "type": "string"},
      settings: {"default": {"json": {}}, "type": "json"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "key"}], "name": "billing_settings_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  coupon_redemptions: {
    access: "tenant", grants: ["select"],
    columns: {
      coupon_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      redeemed_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "coupon_redemptions_pkey", "primary": true},
      {"cols": [{"col": "coupon_id"}, {"col": "tenant_id"}], "name": "coupon_redemptions_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["coupon_id"], "onDelete": "cascade", "ref": "coupons", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  coupons: {
    access: "platform", grants: [],
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      code: {"required": true, "type": "citext"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_admin_id: {"type": "uuid"},
      currency: {"type": "string"},
      cycles: {"type": "int"},
      duration: {"enum": ["once", "repeating", "forever"], "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["percent", "amount"], "required": true, "type": "string"},
      max_redemptions: {"type": "int"},
      name: {"required": true, "type": "string"},
      partner: {"type": "string"},
      plan_keys: {"default": {"json": []}, "required": true, "type": "string[]"},
      redeemed_count: {"default": 0, "required": true, "type": "int"},
      valid_until: {"type": "date"},
      value: {"required": true, "scale": 2, "type": "decimal"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "coupons_pkey", "primary": true},
      {"cols": [{"col": "code"}], "name": "coupons_code_key"},
    ],
    fks: [
      {"cols": ["created_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((value > (0)::numeric))",
      "CHECK ((redeemed_count >= 0))",
    ],
  },
  payment_events: {
    // Every webhook a payment gateway sent, once each (a repeated delivery is recognised by its event id).
    access: "platform", grants: [],
    columns: {
      detail: {"type": "string"},
      event_id: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      order_id: {"type": "uuid"},
      provider: {"enum": ["stripe", "razorpay"], "required": true, "type": "string"},
      received_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      status: {"enum": ["processed", "ignored", "failed"], "required": true, "type": "string"},
      type: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "payment_events_pkey", "primary": true},
      {"cols": [{"col": "provider"}, {"col": "event_id"}], "name": "payment_events_once"},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "received_at", "desc": true}], "name": "payment_events_time"},
    ],
    checks: [],
  },
  payment_orders: {
    // A payment the workspace was sent to a gateway for, and what to do when it is paid.
    access: "tenant", grants: ["select"],
    columns: {
      amount: {"required": true, "scale": 2, "type": "decimal"},
      checkout_url: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      currency: {"required": true, "type": "string"},
      description: {"required": true, "type": "string"},
      failure_reason: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      invoice_id: {"type": "uuid"},
      paid_at: {"type": "timestamp"},
      // What the payment buys: { kind: 'plan_change' | 'addon' | 'invoice', ... }.
      payload: {"default": {"json": {}}, "required": true, "type": "json"},
      provider: {"enum": ["stripe", "razorpay"], "required": true, "type": "string"},
      provider_order_id: {"type": "string"},
      provider_payment_id: {"type": "string"},
      purpose: {"enum": ["plan_change", "addon", "invoice"], "required": true, "type": "string"},
      status: {"default": "created", "enum": ["created", "paid", "failed", "expired", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "payment_orders_pkey", "primary": true},
      {"cols": [{"col": "provider"}, {"col": "provider_order_id"}], "name": "payment_orders_provider_ref", "where": [{"col": "provider_order_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["invoice_id"], "onDelete": "set_null", "ref": "invoices", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "payment_orders_tenant"},
    ],
    checks: [
      "CHECK ((amount > (0)::numeric))",
    ],
  },
  subscription_addons: {
    access: "tenant", grants: ["select"],
    columns: {
      addon_id: {"required": true, "type": "uuid"},
      cancel_at_period_end: {"default": false, "required": true, "type": "bool"},
      cancelled_at: {"type": "timestamp"},
      currency: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      quantity: {"required": true, "type": "int"},
      started_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      status: {"default": "active", "enum": ["active", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      // Price of one unit per month at purchase.
      unit_price: {"required": true, "scale": 2, "type": "decimal"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "subscription_addons_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "addon_id"}], "name": "subscription_addons_one_active", "where": [{"col": "status", "op": "eq", "value": "active"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["addon_id"], "onDelete": "no_action", "ref": "addons", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((quantity >= 1))",
      "CHECK ((unit_price >= (0)::numeric))",
    ],
  },
  ai_interactions: {
    access: "tenant", grants: ["insert", "select", "update"], triggers: ["ai_interactions_guard"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      credits: {"default": 0, "required": true, "type": "int"},
      error: {"type": "string"},
      evidence: {"default": {"json": []}, "required": true, "type": "json"},
      feature: {"enum": ["assistant", "helpdesk_draft", "workflow_draft", "learning_assist"], "required": true, "type": "string"},
      feedback: {"type": "string"},
      feedback_at: {"type": "timestamp"},
      helpful: {"type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      input_tokens: {"default": 0, "required": true, "type": "int"},
      latency_ms: {"default": 0, "required": true, "type": "int"},
      membership_id: {"type": "uuid"},
      model: {"required": true, "type": "string"},
      output_tokens: {"default": 0, "required": true, "type": "int"},
      prompt_version: {"required": true, "type": "string"},
      provider: {"required": true, "type": "string"},
      purged_at: {"type": "timestamp"},
      redactions: {"default": {"json": {}}, "required": true, "type": "json"},
      request: {"type": "json"},
      response: {"type": "string"},
      status: {"enum": ["ok", "no_sources", "refused", "error", "over_limit"], "required": true, "type": "string"},
      subject_id: {"type": "uuid"},
      subject_type: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "ai_interactions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "ai_interactions_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "ai_interactions_month"},
      {"cols": [{"col": "tenant_id"}, {"col": "subject_type"}, {"col": "subject_id"}], "name": "ai_interactions_subject"},
    ],
    checks: [
      "CHECK ((input_tokens >= 0))",
      "CHECK ((output_tokens >= 0))",
      "CHECK ((credits >= 0))",
      "CHECK ((latency_ms >= 0))",
      "CHECK ((length(feedback) <= 500))",
    ],
  },
  ai_settings: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      features: {"default": {"json": {}}, "required": true, "type": "json"},
      prompt_log_days: {"default": 90, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "ai_settings_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "updated_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((prompt_log_days >= 7) AND (prompt_log_days <= 730)))",
    ],
  },
  announcement_receipts: {
    access: "tenant", grants: ["insert", "select", "update"], triggers: ["announcement_receipts_guard"],
    columns: {
      acknowledged_at: {"type": "timestamp"},
      // The announcement's ack_version this acknowledgement is for; earlier ones move to ack_history.
      acknowledged_version: {"type": "int"},
      ack_history: {"default": {"json": []}, "required": true, "type": "json"},
      announcement_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      read_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "announcement_id"}, {"col": "membership_id"}], "name": "announcement_receipts_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "announcement_id"], "onDelete": "cascade", "ref": "announcements", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  announcements: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["announcements_guard"],
    columns: {
      // Ack version: raised when a published announcement is reworded and people are asked to acknowledge again.
      ack_version: {"default": 1, "required": true, "type": "int"},
      // Who it is for ({ all, membershipIds, departmentIds, designationIds, groupIds }); null = the older addressing by
      // legal entity, department and location. Legal entity and location also narrow a new-style audience.
      audience: {"type": "json"},
      // Plain text (the mobile app and notifications show it); body_html is the rich text, cleaned on the server.
      body: {"required": true, "type": "string"},
      body_html: {"type": "string"},
      category: {"default": "general", "enum": ["general", "policy", "event", "holiday", "celebration", "safety", "benefits", "it", "other"], "required": true, "type": "string"},
      // Rich announcements (migration 0310): the cover picture (a comm_files image) shown big at the top.
      cover_file_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      deleted_at: {"type": "timestamp"},
      deleted_by_membership_id: {"type": "uuid"},
      department_id: {"type": "uuid"},
      edited_at: {"type": "timestamp"},
      edited_by_membership_id: {"type": "uuid"},
      // When it was last emailed to its audience (send_email), and which version went out.
      emailed_at: {"type": "timestamp"},
      emailed_version: {"type": "int"},
      expires_on: {"type": "date"},
      file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Pictures inside the body (uploaded comm_files), worked out from body_html on every save.
      image_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      legal_entity_id: {"type": "uuid"},
      location_id: {"type": "uuid"},
      pinned: {"default": false, "required": true, "type": "bool"},
      priority: {"default": "normal", "enum": ["normal", "important", "urgent"], "required": true, "type": "string"},
      // When a scheduled announcement goes out (status "scheduled" until then).
      publish_at: {"type": "timestamp"},
      published_at: {"type": "timestamp"},
      published_by_membership_id: {"type": "uuid"},
      // When HR last reminded the people who had not acknowledged (at most once an hour).
      reminded_at: {"type": "timestamp"},
      requires_ack: {"default": false, "required": true, "type": "bool"},
      scheduled_by_membership_id: {"type": "uuid"},
      // Also email it to the audience when it is published.
      send_email: {"default": false, "required": true, "type": "bool"},
      status: {"default": "draft", "enum": ["draft", "scheduled", "published", "archived"], "required": true, "type": "string"},
      // A line or two under the subject (feed card, email preview).
      summary: {"default": "", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      // The designed banner: none, diwali, festive, celebration, holiday, winter, company, wellbeing or safety.
      theme: {"default": "none", "enum": ["none", "diwali", "festive", "celebration", "holiday", "winter", "company", "wellbeing", "safety"], "required": true, "type": "string"},
      // The subject (the post's headline and the email subject).
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Raised on every change to the wording, audience or files after publishing.
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "announcements_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "announcements_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "published_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "published_at", "desc": true}], "name": "announcements_feed"},
      {"cols": [{"col": "status"}, {"col": "publish_at"}], "name": "announcements_due", "where": [{"col": "status", "op": "eq", "value": "scheduled"}]},
    ],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 200)))",
      "CHECK (((length(body) >= 1) AND (length(body) <= 20000)))",
    ],
  },
  announcement_emails: {
    // Rich announcements (migration 0310): each email copy of an announcement, one row per person and version. Its
    // delivery status is read from email_messages, so HR sees who was emailed and whether it went out.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      address: {"required": true, "type": "string"},
      announcement_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email_message_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "announcement_emails_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "announcement_id"}, {"col": "membership_id"}, {"col": "version"}], "name": "announcement_emails_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "announcement_id"], "onDelete": "cascade", "ref": "announcements", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  announcement_templates: {
    // Rich announcements (migration 0310): templates a Super Workspace or HR Workspace saved for later (beside the ready
    // ones in contracts). Starting an announcement from one copies it; changing the template later changes nothing sent.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      body_html: {"required": true, "type": "string"},
      category: {"default": "general", "enum": ["general", "policy", "event", "holiday", "celebration", "safety", "benefits", "it", "other"], "required": true, "type": "string"},
      cover_file_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      image_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      name: {"required": true, "type": "string"},
      priority: {"default": "normal", "enum": ["normal", "important", "urgent"], "required": true, "type": "string"},
      summary: {"default": "", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      theme: {"default": "none", "enum": ["none", "diwali", "festive", "celebration", "holiday", "winter", "company", "wellbeing", "safety"], "required": true, "type": "string"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "announcement_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "announcement_templates_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  api_keys: {
    access: "tenant", grants: ["insert", "select", "update"], triggers: ["api_keys_guard"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      expires_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_used_at: {"type": "timestamp"},
      last_used_ip: {"type": "string"},
      name: {"required": true, "type": "string"},
      prefix: {"required": true, "type": "string"},
      revoked_at: {"type": "timestamp"},
      revoked_by_membership_id: {"type": "uuid"},
      scopes: {"required": true, "type": "string[]"},
      secret_hash: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      use_count: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "api_keys_pkey", "primary": true},
      {"cols": [{"col": "prefix"}], "name": "api_keys_prefix_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "api_keys_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "revoked_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "api_keys_tenant"},
    ],
    checks: [
      "CHECK (((length(name) >= 3) AND (length(name) <= 80)))",
      "CHECK ((prefix ~ '^[a-z0-9]{10}$'::text))",
      "CHECK ((length(secret_hash) = 64))",
      "CHECK (((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 30)))",
    ],
  },
  application_events: {
    access: "tenant", grants: ["insert", "select"], triggers: ["reject_mutation"],
    columns: {
      actor_membership_id: {"type": "uuid"},
      application_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"default": {"json": {}}, "required": true, "type": "json"},
      from_stage_id: {"type": "uuid"},
      id: {"identity": true, "required": true, "type": "int"},
      kind: {"enum": ["applied", "stage_changed", "rejected", "withdrawn", "reopened", "interview_scheduled", "interview_cancelled", "feedback_submitted", "offer_drafted", "offer_submitted", "offer_approved", "offer_rejected", "offer_sent", "offer_accepted", "offer_declined", "offer_withdrawn", "hired", "email_queued", "anonymized"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_stage_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "application_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "application_id"], "onDelete": "cascade", "ref": "applications", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "application_id"}, {"col": "id"}], "name": "application_events_application"},
    ],
    checks: [],
  },
  applications: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      applied_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      candidate_id: {"required": true, "type": "uuid"},
      cover_note: {"type": "string"},
      created_by_membership_id: {"type": "uuid"},
      decided_at: {"type": "timestamp"},
      employee_id: {"type": "uuid"},
      hired_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      rejection_note: {"type": "string"},
      rejection_reason: {"enum": ["not_qualified", "better_candidate", "salary", "location", "no_show", "withdrew", "position_closed", "other"], "type": "string"},
      requisition_id: {"required": true, "type": "uuid"},
      source: {"enum": ["career_site", "referral", "agency", "sourced", "manual"], "required": true, "type": "string"},
      stage_entered_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      stage_id: {"required": true, "type": "uuid"},
      status: {"default": "active", "enum": ["active", "rejected", "withdrawn", "hired"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "applications_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "applications_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_id"}, {"col": "requisition_id"}], "name": "applications_tenant_id_candidate_id_requisition_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "requisition_id"], "onDelete": "no_action", "ref": "job_requisitions", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "stage_id"], "onDelete": "no_action", "ref": "recruitment_stages", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "requisition_id"}, {"col": "status"}], "name": "applications_requisition"},
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_id"}], "name": "applications_candidate"},
    ],
    checks: [
      "CHECK ((length(cover_note) <= 3000))",
      "CHECK ((length(rejection_note) <= 2000))",
      "CHECK (((status = 'rejected'::text) = (rejection_reason IS NOT NULL)))",
      "CHECK (((status <> 'hired'::text) OR (employee_id IS NOT NULL)))",
    ],
  },
  appraisal_cycles: {
    // An appraisal period: the form(s) people fill in, the deadlines for each stage and who is in it.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      closed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      department_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      // Null: each person's form is picked by the forms' rules.
      form_id: {"type": "uuid"},
      hr_due: {"type": "date"},
      hr_reviewer_membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      launched_at: {"type": "timestamp"},
      manager_due: {"required": true, "type": "date"},
      name: {"required": true, "type": "string"},
      period_end: {"required": true, "type": "date"},
      period_start: {"required": true, "type": "date"},
      self_due: {"required": true, "type": "date"},
      status: {"default": "draft", "enum": ["draft", "active", "closed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "appraisal_cycles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "appraisal_cycles_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "appraisal_cycles_recent"},
    ],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
    ],
  },
  appraisal_forms: {
    // Appraisal forms HR builds (packages/contracts/src/appraisals.ts appraisalDefinition): sections, questions,
    // weights, the rating scale, bands and the final-score method. Cycles copy the definition when they launch.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      archived_at: {"type": "timestamp"},
      audience: {"default": "all", "enum": ["all", "managers", "non_managers"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      definition: {"required": true, "type": "json"},
      department_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      description: {"type": "string"},
      designation_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_default: {"default": false, "required": true, "type": "bool"},
      name: {"required": true, "type": "string"},
      // The built-in template it was made from, if any.
      template_key: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "appraisal_forms_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "appraisal_forms_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
    ],
  },
  appraisals: {
    // One person's appraisal in a cycle, with the form as it was at launch, every score and answer by stage, and
    // the results. Stages: self -> manager -> hr -> finalized -> published.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      cycle_id: {"required": true, "type": "uuid"},
      definition: {"required": true, "type": "json"},
      employee_answers: {"default": {"json": {}}, "required": true, "type": "json"},
      employee_id: {"required": true, "type": "uuid"},
      final_percent_override: {"type": "decimal", "scale": 1},
      final_scores: {"default": {"json": {}}, "required": true, "type": "json"},
      finalized_at: {"type": "timestamp"},
      finalized_by_membership_id: {"type": "uuid"},
      form_id: {"type": "uuid"},
      history: {"default": {"json": []}, "required": true, "type": "json"},
      hr_answers: {"default": {"json": {}}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Whether the person managed people at launch (manager-only sections apply).
      is_manager: {"default": false, "required": true, "type": "bool"},
      manager_answers: {"default": {"json": {}}, "required": true, "type": "json"},
      manager_employee_id: {"type": "uuid"},
      manager_submitted_at: {"type": "timestamp"},
      override_reason: {"type": "string"},
      published_at: {"type": "timestamp"},
      // Results as last worked out: {selfPercent, managerPercent, hrPercent, calculatedPercent, finalPercent, band}.
      result: {"default": {"json": {}}, "required": true, "type": "json"},
      self_submitted_at: {"type": "timestamp"},
      stage: {"default": "self", "enum": ["self", "manager", "hr", "finalized", "published"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "appraisals_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "appraisals_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "cycle_id"}, {"col": "employee_id"}], "name": "appraisals_one_per_cycle"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "cycle_id"], "onDelete": "cascade", "ref": "appraisal_cycles", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "appraisals_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "manager_employee_id"}, {"col": "stage"}], "name": "appraisals_manager"},
    ],
    checks: [],
  },
  chat_conversations: {
    // Internal chat (Communication): one to one ("direct"), groups, departments and an employee's conversation with the
    // HR team ("hr", seen by everyone who handles the HR helpdesk). The latest message is copied here for the list.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      department_id: {"type": "uuid"},
      // Sorted pair of membership ids for a direct conversation, so there is only one per pair.
      direct_key: {"type": "string"},
      // The employee an HR conversation is with.
      employee_membership_id: {"type": "uuid"},
      // When someone in the HR team last received the employee's messages (their app listed or got them), for "Delivered".
      hr_delivered_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["direct", "group", "department", "hr"], "required": true, "type": "string"},
      // { body, senderMembershipId, at }
      last_message: {"type": "json"},
      last_message_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"default": "", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "chat_conversations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "direct_key"}], "name": "chat_conversations_one_direct", "where": [{"col": "direct_key", "op": "notnull"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_membership_id"}], "name": "chat_conversations_one_hr", "where": [{"col": "employee_membership_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "kind"}, {"col": "last_message_at", "desc": true}], "name": "chat_conversations_by_kind"},
    ],
    checks: [],
  },
  chat_members: {
    // Who is in a conversation, and how far each has received and read. HR team members of an "hr" conversation get a
    // row when they first open it (to keep their read position); being in the HR team is what lets them in.
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      conversation_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      joined_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      last_delivered_at: {"type": "timestamp"},
      last_read_at: {"type": "timestamp"},
      left_at: {"type": "timestamp"},
      membership_id: {"required": true, "type": "uuid"},
      muted: {"default": false, "required": true, "type": "bool"},
      role: {"default": "member", "enum": ["owner", "member", "hr"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "chat_members_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "conversation_id"}, {"col": "membership_id"}], "name": "chat_members_one_per_person"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "chat_members_by_person"},
    ],
    checks: [],
  },
  chat_messages: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      body: {"default": "", "required": true, "type": "string"},
      client_id: {"type": "string"},
      conversation_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      deleted_at: {"type": "timestamp"},
      // Who deleted it (the sender, or HR), and what it said, kept for CHAT_UNDO_SECONDS so the delete can be undone.
      deleted_by_membership_id: {"type": "uuid"},
      deleted_body: {"type": "string"},
      deleted_file_ids: {"type": "uuid[]"},
      edited_at: {"type": "timestamp"},
      file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Emoji reactions: emoji to the memberships that reacted with it (issue #86).
      reactions: {"default": {"json": {}}, "required": true, "type": "json"},
      // Who sent it, as it was at sending: level (super, hr, employee) and workspace name (company or HR Workspace).
      // Older messages have neither; they show the sender's current level.
      sender_level: {"enum": ["super", "hr", "employee"], "type": "string"},
      // Null for a note SampCrew adds ("Asha added Ravi").
      sender_membership_id: {"type": "uuid"},
      sender_workspace: {"type": "string"},
      system: {"default": false, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "chat_messages_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "sender_membership_id"}, {"col": "client_id"}], "name": "chat_messages_one_per_client_id", "where": [{"col": "client_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "conversation_id"}, {"col": "created_at", "desc": true}], "name": "chat_messages_by_conversation"},
    ],
    checks: [],
  },
  comm_email_recipients: {
    // One row per person an HR email went to, with its delivery status (copied from email_messages as it is sent).
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      address: {"required": true, "type": "citext"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email_id: {"required": true, "type": "uuid"},
      email_message_id: {"type": "uuid"},
      employee_id: {"type": "uuid"},
      error: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "to", "enum": ["to", "cc", "bcc"], "required": true, "type": "string"},
      membership_id: {"type": "uuid"},
      sent_at: {"type": "timestamp"},
      status: {"default": "queued", "enum": ["queued", "sent", "failed", "skipped"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_email_recipients_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "email_id"}], "name": "comm_email_recipients_by_email"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "comm_email_recipients_by_employee"},
      {"cols": [{"col": "status"}], "name": "comm_email_recipients_queued", "where": [{"col": "status", "op": "eq", "value": "queued"}]},
    ],
    checks: [],
  },
  comm_emails: {
    // Emails HR writes in Communication: drafts, then sent to an audience through the workspace's email provider.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      // { all, membershipIds, departmentIds, designationIds, groupIds }
      audience: {"default": {"json": {}}, "required": true, "type": "json"},
      bcc: {"default": {"json": []}, "required": true, "type": "string[]"},
      cc: {"default": {"json": []}, "required": true, "type": "string[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      failed_count: {"default": 0, "required": true, "type": "int"},
      file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      html: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      recipient_count: {"default": 0, "required": true, "type": "int"},
      sent_at: {"type": "timestamp"},
      sent_by_membership_id: {"type": "uuid"},
      sent_count: {"default": 0, "required": true, "type": "int"},
      status: {"default": "draft", "enum": ["draft", "sending", "sent", "partly_failed", "failed"], "required": true, "type": "string"},
      subject: {"default": "", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      text: {"default": "", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_emails_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "updated_at", "desc": true}], "name": "comm_emails_by_status"},
    ],
    checks: [],
  },
  comm_files: {
    // Files attached to chat messages, HR emails and announcements. Downloaded through short signed links.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      sha256: {"required": true, "type": "string"},
      size: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"required": true, "type": "string"},
      uploaded_by_membership_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_files_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  comm_groups: {
    // HR's own lists of people (Communication > Groups), used as an audience for emails and announcements.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      // The group chat opened from the group (Communication > Groups > Open group chat); its members follow the group.
      chat_conversation_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_groups_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "comm_groups_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  approval_categories: {
    // HR's own approval categories (Approval settings), checked before the built-in ones in contracts/approval-categories.ts.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      color: {"default": "#4f46e5", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      icon: {"default": "inbox", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      label: {"required": true, "type": "string"},
      position: {"default": 0, "required": true, "type": "int"},
      // { resourceTypes, leaveTypeCodes, paid, halfDay, expenseCategoryIds }
      rule: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "approval_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "approval_categories_tenant_id_key_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(label) >= 2) AND (length(label) <= 60)))",
    ],
  },
  approval_policies: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      resource_type: {"required": true, "type": "string"},
      steps: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "approval_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "resource_type"}], "name": "approval_policies_tenant_id_resource_type_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((resource_type ~ '^[a-z_]+$'::text))",
      "CHECK (((jsonb_typeof(steps) = 'array'::text) AND ((jsonb_array_length(steps) >= 1) AND (jsonb_array_length(steps) <= 5))))",
    ],
  },
  approval_requests: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      requested_by_membership_id: {"type": "uuid"},
      resource_id: {"required": true, "type": "uuid"},
      resource_type: {"required": true, "type": "string"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "cancelled", "changes_requested"], "required": true, "type": "string"},
      // Requests: "any" means one approver of a stage is enough (the others are skipped); absent or "all": every step.
      mode: {"enum": ["any", "all"], "type": "string"},
      subject_employee_id: {"type": "uuid"},
      summary: {"required": true, "type": "string"},
      // Facts the approvals page groups by (leave type code, half day, expense category), set by the owning module.
      meta: {"type": "json"},
      // Approval category key (contracts approvals.ts), worked out when the request starts.
      category: {"type": "string"},
      // Set when the engine approved it without a person (the sole Owner raised it and nobody else can decide).
      auto_approved: {"type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "approval_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "approval_requests_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "subject_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "requested_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "resource_type"}, {"col": "resource_id"}], "name": "approval_requests_resource"},
      {"cols": [{"col": "tenant_id"}, {"col": "requested_by_membership_id"}, {"col": "created_at", "desc": true}], "name": "approval_requests_requester"},
      {"cols": [{"col": "tenant_id"}, {"col": "subject_employee_id"}, {"col": "created_at", "desc": true}], "name": "approval_requests_subject"},
    ],
    checks: [],
  },
  approval_steps: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      // The HR Workspace whose admins decide a hr_workspace step (null with kind hr_workspace: the company's HR team).
      approver_hr_workspace_id: {"type": "uuid"},
      approver_membership_id: {"type": "uuid"},
      approver_role_key: {"type": "string"},
      // Shown to the person who asked: "HR Workspace approval", "Super Workspace approval", "Manager approval".
      authority: {"enum": ["manager", "hr", "super", "other"], "type": "string"},
      comment: {"type": "string"},
      decided_at: {"type": "timestamp"},
      decided_by_membership_id: {"type": "uuid"},
      // Set when the step waited too long: the Super Workspace was told and may decide it too.
      escalated_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["manager", "skip_level_manager", "role", "hr_workspace", "super_workspace", "person"], "required": true, "type": "string"},
      request_id: {"required": true, "type": "uuid"},
      seq: {"required": true, "type": "int"},
      // Steps with the same stage are decided at the same time (any order); the next stage starts when all are approved.
      // Absent on steps made before parallel stages: their stage is their seq.
      stage: {"type": "int"},
      status: {"enum": ["waiting", "pending", "approved", "rejected", "skipped", "cancelled", "changes_requested"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "approval_steps_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "request_id"}, {"col": "seq"}], "name": "approval_steps_tenant_id_request_id_seq_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "request_id"], "onDelete": "cascade", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approver_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "decided_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "approver_membership_id"}], "name": "approval_steps_inbox", "where": [{"col": "status", "op": "eq", "value": "pending"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "approver_role_key"}], "name": "approval_steps_role_inbox", "where": [{"col": "status", "op": "eq", "value": "pending"}]},
    ],
    checks: [
      "CHECK ((length(comment) <= 1000))",
      "CHECK (((approver_membership_id IS NOT NULL) OR (approver_role_key IS NOT NULL)))",
    ],
  },
  attendance_corrections: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      approval_request_id: {"type": "uuid"},
      // Why the day needs correcting (contracts correctionInput.category).
      category: {"default": "other", "enum": ["forgot_check_in", "forgot_check_out", "technical_issue", "location_issue", "worked_elsewhere", "other"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      decided_by_membership_id: {"type": "uuid"},
      // The approver's remarks; a rejection always has one.
      decided_reason: {"type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      punches: {"required": true, "type": "json"},
      // The work arrangement asked for (office, remote, hybrid), applied as the day's correction when approved.
      work_mode: {"enum": ["office", "remote", "hybrid"], "type": "string"},
      reason: {"required": true, "type": "string"},
      requested_by_membership_id: {"type": "uuid"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      work_date: {"required": true, "type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_corrections_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_corrections_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "attendance_corrections_one_pending", "where": [{"col": "status", "op": "eq", "value": "pending"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((jsonb_typeof(punches) = 'array'::text) AND ((jsonb_array_length(punches) >= 0) AND (jsonb_array_length(punches) <= 6))))",
      "CHECK (((length(reason) >= 3) AND (length(reason) <= 500)))",
    ],
  },
  attendance_days: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      approved_overtime_minutes: {"default": 0, "required": true, "type": "int"},
      break_minutes: {"default": 0, "required": true, "type": "int"},
      // Breaks the person punched (out and back in) and their minutes, for the attendance calendar (1 December 2026).
      break_count: {"default": 0, "type": "int"},
      punched_break_minutes: {"default": 0, "type": "int"},
      computed_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      day_type: {"enum": ["working", "weekly_off", "holiday"], "required": true, "type": "string"},
      early_leave_minutes: {"default": 0, "required": true, "type": "int"},
      employee_id: {"required": true, "type": "uuid"},
      engine_version: {"required": true, "type": "int"},
      explanation: {"default": {"json": []}, "required": true, "type": "json"},
      first_in: {"type": "timestamp"},
      flags: {"default": {"json": []}, "required": true, "type": "string[]"},
      last_out: {"type": "timestamp"},
      late_minutes: {"default": 0, "required": true, "type": "int"},
      schedule_kind: {"enum": ["wfh", "special"], "type": "string"},
      schedule_reason: {"type": "string"},
      leave_part: {"enum": ["full", "first_half", "second_half"], "type": "string"},
      overtime_minutes: {"default": 0, "required": true, "type": "int"},
      punch_count: {"default": 0, "required": true, "type": "int"},
      shift_template_id: {"type": "uuid"},
      status: {"enum": ["present", "half_day", "absent", "missing_punch", "on_leave", "half_day_leave", "holiday", "weekly_off", "in_progress", "not_joined", "not_in_yet"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      work_date: {"required": true, "type": "date"},
      // Where the day was worked (contracts work-mode.ts, 2026-11-25): office, remote or hybrid, or
      // pending_verification while a location could not be verified. work_mode is what counts (HR's correction when
      // there is one), work_mode_auto what the engine decided, work_mode_guess its answer from verified time only.
      work_mode: {"enum": ["office", "remote", "hybrid", "pending_verification"], "type": "string"},
      work_mode_auto: {"enum": ["office", "remote", "hybrid", "pending_verification"], "type": "string"},
      work_mode_guess: {"enum": ["office", "remote", "hybrid"], "type": "string"},
      // True while the person is still checked in (the result can change at check-out).
      work_mode_provisional: {"default": false, "required": true, "type": "bool"},
      office_minutes: {"default": 0, "required": true, "type": "int"},
      remote_minutes: {"default": 0, "required": true, "type": "int"},
      unverified_minutes: {"default": 0, "required": true, "type": "int"},
      work_mode_places: {"default": {"json": []}, "required": true, "type": "string[]"},
      work_mode_issues: {"default": {"json": []}, "required": true, "type": "string[]"},
      work_mode_explanation: {"default": {"json": []}, "required": true, "type": "json"},
      // {checkIn, checkOut: {zone, place, verification, distanceM}, transitions: [{at, from, to}]}.
      work_mode_detail: {"type": "json"},
      // HR's verification or correction: {mode, reason, byMembershipId, byName, at, source: hr | correction}.
      work_mode_override: {"type": "json"},
      // One-time notices already sent for the day (missing_check_out), so the hourly job sends each once.
      notices_sent: {"default": {"json": []}, "required": true, "type": "string[]"},
      worked_minutes: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "attendance_days_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "shift_template_id"], "onDelete": "no_action", "ref": "shift_templates", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "work_date"}, {"col": "status"}], "name": "attendance_days_date"},
      {"cols": [{"col": "tenant_id"}, {"col": "work_date"}, {"col": "work_mode"}], "name": "attendance_days_work_mode"},
    ],
    checks: [],
  },
  attendance_devices: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      allowed_ips: {"default": {"json": []}, "required": true, "type": "string[]"},
      api_token_hash: {"type": "string"},
      api_token_hint: {"type": "string"},
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      direction_from_device: {"default": true, "required": true, "type": "bool"},
      expected_interval_seconds: {"default": 300, "required": true, "type": "int"},
      firmware: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      last_error_at: {"type": "timestamp"},
      last_punch_at: {"type": "timestamp"},
      last_seen_at: {"type": "timestamp"},
      location_id: {"required": true, "type": "uuid"},
      model: {"type": "string"},
      name: {"required": true, "type": "string"},
      offline_alerted_at: {"type": "timestamp"},
      paused_at: {"type": "timestamp"},
      paused_by_admin_id: {"type": "uuid"},
      paused_reason: {"type": "string"},
      protocol: {"default": "push_http", "enum": ["push_http", "device_api"], "required": true, "type": "string"},
      records_accepted: {"default": 0, "required": true, "type": "int"},
      records_duplicate: {"default": 0, "required": true, "type": "int"},
      records_rejected: {"default": 0, "required": true, "type": "int"},
      reported_punch_count: {"type": "int"},
      reported_user_count: {"type": "int"},
      serial_number: {"required": true, "type": "string"},
      simulated: {"default": false, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
      time_zone: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      vendor: {"enum": ["zkteco", "essl", "hikvision", "matrix", "realtime", "suprema", "generic"], "required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_devices_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_devices_tenant_id_id_key"},
      {"cols": [{"col": "api_token_hash"}], "name": "attendance_devices_api_token_hash_key"},
      {"cols": [{"col": "vendor"}, {"col": "serial_number", "fold": "upper"}], "name": "attendance_devices_serial", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["paused_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
      "CHECK ((serial_number ~ '^[A-Za-z0-9_-]{4,40}$'::text))",
      "CHECK (((expected_interval_seconds >= 30) AND (expected_interval_seconds <= 86400)))",
      "CHECK (((protocol <> 'push_http'::text) OR (vendor = ANY (ARRAY['zkteco'::text, 'essl'::text]))))",
      "CHECK (((paused_reason IS NULL) OR ((length(paused_reason) >= 5) AND (length(paused_reason) <= 300))))",
      "CHECK (((protocol = 'device_api'::text) = (api_token_hash IS NOT NULL)))",
    ],
  },
  attendance_events: {
    access: "tenant", grants: ["insert", "select"], triggers: ["reject_mutation"],
    columns: {
      accuracy_m: {"scale": 1, "type": "decimal"},
      arrived_after_lock: {"default": false, "required": true, "type": "bool"},
      captured_at: {"required": true, "type": "timestamp"},
      // Web Portal punches: the kind of device the browser ran on, so attendance lists show phone or laptop. Added by 0600.
      client_device: {"enum": ["phone", "tablet", "computer"], "type": "string"},
      correction_id: {"type": "uuid"},
      device_id: {"type": "uuid"},
      device_local_time: {"type": "string"},
      device_user_id: {"type": "string"},
      direction: {"default": "unknown", "enum": ["in", "out", "unknown"], "required": true, "type": "string"},
      distance_m: {"type": "int"},
      employee_id: {"type": "uuid"},
      geofence_result: {"enum": ["inside", "outside", "unknown", "not_configured", "not_required", "kiosk"], "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kiosk_id: {"type": "uuid"},
      latitude: {"scale": 6, "type": "decimal"},
      longitude: {"scale": 6, "type": "decimal"},
      mobile_device_id: {"type": "uuid"},
      note: {"type": "string"},
      payload_sha256: {"type": "string"},
      raw: {"type": "json"},
      received_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      recorded_by_membership_id: {"type": "uuid"},
      remote_ip: {"type": "string"},
      risk_flags: {"default": {"json": []}, "required": true, "type": "string[]"},
      source: {"enum": ["web", "mobile", "qr", "device", "import", "correction"], "required": true, "type": "string"},
      source_event_id: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      verify_method: {"enum": ["fingerprint", "face", "card", "pin", "palm", "qr", "unknown"], "type": "string"},
      // Where the punch was for office / home classification, worked out when it was recorded (contracts resolveZone).
      // The coordinates themselves go to attendance_locations, which follows the company's retention period.
      work_zone: {"enum": ["office", "remote", "unverified", "neutral"], "type": "string"},
      location_verification: {"enum": ["verified", "device", "network", "no_location", "denied", "unavailable", "poor_accuracy", "mock_location", "not_needed"], "type": "string"},
      work_place_id: {"type": "uuid"},
      work_place_name: {"type": "string"},
      work_place_kind: {"enum": ["office", "site"], "type": "string"},
      // Office network check (29 December 2026, contracts office-network.ts): whether the address of a live web or
      // phone punch was one of the office networks (office) or not (other); null when there was nothing to compare.
      // Verification "network" means the network settled a punch whose location was missing or too vague. Added by 0710.
      network_match: {"enum": ["office", "other"], "type": "string"},
      network_place_name: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_events_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "source"}, {"col": "source_event_id"}], "name": "attendance_events_tenant_id_source_source_event_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "device_id"], "onDelete": "no_action", "ref": "attendance_devices", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "kiosk_id"], "onDelete": "no_action", "ref": "attendance_kiosks", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "correction_id"], "onDelete": "no_action", "ref": "attendance_corrections", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "mobile_device_id"], "onDelete": "no_action", "ref": "mobile_devices", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "captured_at"}], "name": "attendance_events_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "device_id"}, {"col": "device_user_id"}, {"col": "captured_at"}], "name": "attendance_events_device_user"},
      {"cols": [{"col": "tenant_id"}, {"col": "captured_at", "desc": true}], "name": "attendance_events_flagged", "whereRaw": "(risk_flags <> '{}'::text[])"},
      // The activity log email reads new punches in arrival order (0630).
      {"cols": [{"col": "tenant_id"}, {"col": "received_at"}], "name": "attendance_events_received"},
    ],
    checks: [
      "CHECK (((length(source_event_id) >= 1) AND (length(source_event_id) <= 200)))",
      "CHECK (((employee_id IS NOT NULL) OR ((device_id IS NOT NULL) AND (device_user_id IS NOT NULL))))",
      "CHECK ((risk_flags <@ ARRAY['offline'::text, 'clock_changed'::text, 'clock_unverified'::text, 'mock_location'::text]))",
    ],
  },
  attendance_kiosks: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_seen_at: {"type": "timestamp"},
      location_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      revoked_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      token_hash: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_kiosks_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_kiosks_tenant_id_id_key"},
      {"cols": [{"col": "token_hash"}], "name": "attendance_kiosks_token_hash_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
    ],
  },
  attendance_penalties: {
    // Salary deductions for attendance discipline, one per employee and month for late coming (the highest tier of
    // late reminders reached) and one per same-day leave request. Payroll deducts the active ones for the month.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      // percent: of the month's gross pay; days: days of pay at monthly gross / days in the month.
      basis: {"enum": ["percent", "days"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["late_coming", "same_day_leave"], "required": true, "type": "string"},
      leave_request_id: {"type": "uuid"},
      // The calendar month it is deducted in, YYYY-MM.
      month: {"required": true, "type": "string"},
      reason: {"type": "string"},
      // Late coming: the reminders counted, and the tier they reached.
      reminder_count: {"type": "int"},
      // auto: by the workspace policy; manual: set by a manager or HR.
      source: {"enum": ["auto", "manual"], "required": true, "type": "string"},
      // active: deducted; waived: a manager or HR waived it; cancelled: no longer applies (reminders withdrawn, leave rejected or cancelled).
      status: {"default": "active", "enum": ["active", "waived", "cancelled"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      status_by_membership_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      tier_reminders: {"type": "int"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      value: {"required": true, "type": "string"},
      work_date: {"type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_penalties_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_penalties_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "month"}], "name": "attendance_penalties_one_late_month", "where": [{"col": "kind", "op": "eq", "value": "late_coming"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "leave_request_id"}], "name": "attendance_penalties_one_per_leave", "where": [{"col": "kind", "op": "eq", "value": "same_day_leave"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "leave_request_id"], "onDelete": "cascade", "ref": "leave_requests", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "month"}, {"col": "employee_id"}], "name": "attendance_penalties_month"},
    ],
    checks: [
      "CHECK ((length(reason) <= 500))",
      "CHECK ((length(status_reason) <= 500))",
    ],
  },
  attendance_periods: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"type": "uuid"},
      locked_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      locked_by: {"type": "uuid"},
      note: {"type": "string"},
      period_end: {"required": true, "type": "date"},
      period_start: {"required": true, "type": "date"},
      tenant_id: {"required": true, "type": "uuid"},
      unlock_reason: {"type": "string"},
      unlocked_at: {"type": "timestamp"},
      unlocked_by: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_periods_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_periods_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "attendance_periods_tenant_id_coalesce_daterange_excl", "skip": "gist"},
    ],
    checks: [
      "CHECK ((period_end >= period_start))",
    ],
  },
  work_mode_settings: {
    // Office / home / hybrid classification rules for the company (contracts workModeSettingsInput), one row per
    // company. No row means the defaults. labels are the Super Workspace's own names for the three arrangements.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      classify_from: {"required": true, "type": "date"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_can_request_correction: {"default": true, "required": true, "type": "bool"},
      enabled: {"default": true, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      labels: {"default": {"json": {}}, "required": true, "type": "json"},
      location_retention_days: {"default": 90, "required": true, "type": "int"},
      // How attendance reads the location, chosen at company registration (contracts LOCATION_TRACKING, issue #86).
      location_tracking: {"default": "punch", "enum": ["off", "punch", "real_time"], "required": true, "type": "string"},
      // Office network addresses (IPv4 / IPv6, or CIDR ranges) for every office (issue #86, IPv6 and the office network
      // check of 29 December 2026): a live punch from one of them is an office sign; see contracts office-network.ts.
      office_ips: {"default": {"json": []}, "required": true, "type": "string[]"},
      max_accuracy_m: {"default": 150, "required": true, "type": "int"},
      min_office_minutes: {"default": 60, "required": true, "type": "int"},
      min_remote_minutes: {"default": 60, "required": true, "type": "int"},
      office_requirement: {"default": "none", "enum": ["none", "check_in", "check_in_out"], "required": true, "type": "string"},
      other_offices: {"default": "office", "enum": ["office", "remote"], "required": true, "type": "string"},
      standard_minutes: {"default": 480, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      transition: {"default": "split", "enum": ["split", "check_in", "check_out"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "work_mode_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "work_mode_settings_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((min_office_minutes >= 0) AND (min_office_minutes <= 720)))",
      "CHECK (((min_remote_minutes >= 0) AND (min_remote_minutes <= 720)))",
      "CHECK (((max_accuracy_m >= 10) AND (max_accuracy_m <= 5000)))",
    ],
  },
  work_sites: {
    // Approved work places besides the company's offices: client sites, temporary project offices, co-working
    // spaces. counts_as says whether time there counts as office or away from office. everyone false: only people
    // assigned to the site (work_assignments.site_ids) may use it.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      address_line: {"type": "string"},
      archived_at: {"type": "timestamp"},
      counts_as: {"default": "office", "enum": ["office", "remote"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      everyone: {"default": false, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "client_site", "enum": ["client_site", "project_office", "coworking", "other"], "required": true, "type": "string"},
      latitude: {"required": true, "scale": 6, "type": "decimal"},
      longitude: {"required": true, "scale": 6, "type": "decimal"},
      name: {"required": true, "type": "string"},
      radius_m: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "work_sites_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "work_sites_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
      "CHECK (((radius_m >= 25) AND (radius_m <= 5000)))",
      "CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))",
      "CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))",
    ],
  },
  work_assignments: {
    // One person's attendance places and rules: offices they may check in at besides their own work location, approved
    // sites, and rules that differ from the company's (null follows the company).
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      min_office_minutes: {"type": "int"},
      min_remote_minutes: {"type": "int"},
      note: {"type": "string"},
      office_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      office_requirement: {"enum": ["none", "check_in", "check_in_out"], "type": "string"},
      site_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "work_assignments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "work_assignments_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  attendance_locations: {
    // The location read at a check-in, check-out or location update the person recorded (kind checkpoint). Only these
    // moments: SampCrew never tracks anyone through the day. Coordinates are removed (purged_at set) after the
    // company's retention period; the zone, place and verification stay for the attendance record.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      accuracy_m: {"scale": 1, "type": "decimal"},
      captured_at: {"required": true, "type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      distance_m: {"type": "int"},
      employee_id: {"required": true, "type": "uuid"},
      event_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["punch", "checkpoint"], "required": true, "type": "string"},
      latitude: {"scale": 6, "type": "decimal"},
      longitude: {"scale": 6, "type": "decimal"},
      place_id: {"type": "uuid"},
      place_kind: {"enum": ["office", "site"], "type": "string"},
      place_name: {"type": "string"},
      purged_at: {"type": "timestamp"},
      source: {"enum": ["web", "mobile", "qr", "device"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      verification: {"enum": ["verified", "device", "network", "no_location", "denied", "unavailable", "poor_accuracy", "mock_location", "not_needed"], "required": true, "type": "string"},
      zone: {"enum": ["office", "remote", "unverified", "neutral"], "required": true, "type": "string"},
      // A reading that could not be verified, settled by the person's own "Update my location" the same day
      // (1 December 2026): the zone and place it now counts as, and the update that settled it. The original
      // verification and coordinates stay as recorded.
      settled_zone: {"enum": ["office", "remote"], "type": "string"},
      settled_place_id: {"type": "uuid"},
      settled_place_name: {"type": "string"},
      settled_by_location_id: {"type": "uuid"},
      settled_at: {"type": "timestamp"},
      // The office network check of the same reading (see attendance_events.network_match). Added by 0710.
      network_match: {"enum": ["office", "other"], "type": "string"},
      network_place_name: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_locations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "kind"}, {"col": "captured_at"}], "name": "attendance_locations_employee_kind"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "captured_at"}], "name": "attendance_locations_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "captured_at"}], "name": "attendance_locations_time"},
    ],
    checks: [
      "CHECK (((latitude IS NULL) = (longitude IS NULL)))",
    ],
  },
  work_mode_changes: {
    // Every change of a day's classification: by the engine (a new punch or correction), by HR (verify or correct,
    // with a reason) or by an approved correction request. Append-only.
    access: "tenant", grants: ["insert", "select"], triggers: ["reject_mutation"],
    columns: {
      by: {"enum": ["system", "hr", "correction"], "required": true, "type": "string"},
      by_membership_id: {"type": "uuid"},
      by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      from_mode: {"enum": ["office", "remote", "hybrid", "pending_verification"], "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      reason: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_mode: {"enum": ["office", "remote", "hybrid", "pending_verification"], "type": "string"},
      work_date: {"required": true, "type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "work_mode_changes_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "work_mode_changes_day"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "work_mode_changes_recent"},
    ],
    checks: [],
  },
  attendance_saved_reports: {
    // Report filters a person saved for later exports (contracts savedReportInput).
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      filters: {"default": {"json": {}}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_saved_reports_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "name", "fold": "lower"}], "name": "attendance_saved_reports_name"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  attendance_policies: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      correction_window_days: {"default": 30, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      default_shift_id: {"type": "uuid"},
      early_window_minutes: {"default": 240, "required": true, "type": "int"},
      geofence_mode: {"default": "warn", "enum": ["off", "warn", "enforce"], "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      location_id: {"type": "uuid"},
      mobile_punch: {"default": true, "required": true, "type": "bool"},
      overtime_requires_approval: {"default": true, "required": true, "type": "bool"},
      qr_punch: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      web_punch: {"default": true, "required": true, "type": "bool"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_policies_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "location_id", "nullEqual": true}], "name": "attendance_policies_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "default_shift_id"], "onDelete": "no_action", "ref": "shift_templates", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((early_window_minutes >= 30) AND (early_window_minutes <= 720)))",
      "CHECK (((correction_window_days >= 0) AND (correction_window_days <= 366)))",
    ],
  },
  attendance_reward_grants: {
    // A reward HR has turned into a real benefit for one winner and month: a bonus that the next payroll run of the
    // employee's legal entity pays as an earning (payroll_run_id while a run holds it, status paid once finalised),
    // or leave days credited at once to the leave ledger (accrual_key RWD:<grant id>). One per rule, employee and
    // month. The payout is copied from the rule when granted, so later rule changes never alter a grant.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      amount: {"scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"type": "string"},
      days: {"scale": 2, "type": "decimal"},
      employee_id: {"required": true, "type": "uuid"},
      granted_by: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      leave_type_id: {"type": "uuid"},
      month: {"required": true, "type": "string"},
      paid_at: {"type": "timestamp"},
      payout_type: {"enum": ["bonus", "leave_credit"], "required": true, "type": "string"},
      payroll_run_id: {"type": "uuid"},
      revoke_reason: {"type": "string"},
      revoked_at: {"type": "timestamp"},
      revoked_by: {"type": "uuid"},
      rule_id: {"required": true, "type": "uuid"},
      rule_name: {"required": true, "type": "string"},
      status: {"enum": ["granted", "credited", "paid", "revoked"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_reward_grants_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_reward_grants_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "rule_id"}, {"col": "employee_id"}, {"col": "month"}], "name": "attendance_reward_grants_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "leave_type_id"], "onDelete": "no_action", "ref": "leave_types", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "status"}], "name": "attendance_reward_grants_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "payroll_run_id"}], "name": "attendance_reward_grants_run"},
    ],
    checks: [
      "CHECK ((length(revoke_reason) <= 300))",
    ],
  },
  attendance_reward_rules: {
    // Attendance rewards HR sets (see packages/contracts/src/rewards.ts): perfect attendance and punctuality.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      allow_half_days: {"default": false, "required": true, "type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      excused_leave_type_ids: {"default": {"json": []}, "required": true, "type": "json"},
      icon: {"default": "trophy", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["perfect_attendance", "punctuality"], "required": true, "type": "string"},
      max_late_days: {"default": 0, "required": true, "type": "int"},
      min_working_days: {"default": 10, "required": true, "type": "int"},
      name: {"required": true, "type": "string"},
      // What a winner receives when HR grants the reward: nothing (recognition only), a bonus line in the next
      // payroll run (amount in the workspace currency) or extra days of one leave type.
      payout_amount: {"scale": 2, "type": "decimal"},
      payout_days: {"scale": 2, "type": "decimal"},
      payout_leave_type_id: {"type": "uuid"},
      payout_type: {"default": "none", "enum": ["none", "bonus", "leave_credit"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attendance_reward_rules_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attendance_reward_rules_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  attrition_reviews: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      by_membership_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"default": "", "required": true, "type": "string"},
      outcome: {"enum": ["action_planned", "no_action", "not_accurate"], "required": true, "type": "string"},
      score_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attrition_reviews_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "score_id"], "onDelete": "cascade", "ref": "attrition_scores", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "attrition_reviews_employee"},
    ],
    checks: [
      "CHECK ((length(note) <= 1000))",
    ],
  },
  attrition_scores: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      band: {"enum": ["low", "medium", "high"], "required": true, "type": "string"},
      computed_on: {"required": true, "type": "date"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      factors: {"default": {"json": []}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      inputs: {"default": {"json": {}}, "required": true, "type": "json"},
      rules_version: {"required": true, "type": "string"},
      score: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "attrition_scores_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "attrition_scores_tenant_id_id_key"},
      {"cols": [{"col": "employee_id"}, {"col": "computed_on"}], "name": "attrition_scores_employee_id_computed_on_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "computed_on", "desc": true}, {"col": "score", "desc": true}], "name": "attrition_scores_latest"},
    ],
    checks: [
      "CHECK (((score >= 0) AND (score <= 100)))",
    ],
  },
  audit_events: {
    access: "tenant", grants: ["insert", "select"], triggers: ["audit_events_chain", "reject_mutation"],
    // Written only by appendAuditEvent (audit-chain.ts): ids are UUIDs and hashes hex strings in MongoDB. An event is
    // inserted with the change it records and pending: true, then given its place in the chain (chain_seq, prev_hash,
    // hash) by linkAuditChain right after that transaction commits.
    columns: {
      action: {"required": true, "type": "string"},
      actor_id: {"type": "uuid"},
      actor_label: {"type": "string"},
      actor_type: {"enum": ["user", "platform_admin", "system", "ai_agent", "integration"], "required": true, "type": "string"},
      chain_seq: {"type": "int"},
      changes: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      hash: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      ip: {"type": "string"},
      metadata: {"default": {"json": {}}, "required": true, "type": "json"},
      pending: {"type": "bool"},
      prev_hash: {"type": "string"},
      request_id: {"type": "string"},
      resource_id: {"type": "string"},
      resource_type: {"required": true, "type": "string"},
      tenant_id: {"type": "uuid"},
      user_agent: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "audit_events_pkey", "primary": true},
      {"cols": [{"col": "tenant_id", "nullEqual": true}, {"col": "chain_seq"}], "name": "audit_events_chain"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "restrict", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "audit_events_tenant_time"},
      {"cols": [{"col": "tenant_id"}, {"col": "resource_type"}, {"col": "resource_id"}], "name": "audit_events_resource"},
      {"cols": [{"col": "tenant_id"}, {"col": "actor_id"}], "name": "audit_events_actor"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at"}, {"col": "id"}], "name": "audit_events_pending", "where": [{"col": "pending", "op": "notnull"}]},
    ],
    checks: [
      "CHECK ((action ~ '^[a-z_]+(\\.[a-z_]+)+$'::text))",
      "CHECK (((chain_seq IS NULL) = (hash IS NULL)))",
      "CHECK (((pending IS NULL) = (hash IS NOT NULL)))",
    ],
  },
  bid_acceptance_links: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      active_from: {"required": true, "type": "timestamp"},
      bid_email_id: {"required": true, "type": "uuid"},
      bid_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      decided_ip: {"type": "string"},
      decided_user_agent: {"type": "string"},
      decision: {"enum": ["accepted", "declined"], "type": "string"},
      decline_reason: {"type": "string"},
      expires_at: {"required": true, "type": "timestamp"},
      first_viewed_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      pdf_sha256: {"type": "string"},
      revoked_at: {"type": "timestamp"},
      sent_to: {"required": true, "type": "citext"},
      signature: {"type": "string"},
      signed_pdf_storage_key: {"type": "string"},
      signer_email: {"type": "citext"},
      signer_name: {"type": "string"},
      signer_title: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      token_hash: {"required": true, "type": "string"},
      version_id: {"required": true, "type": "uuid"},
      view_count: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bid_acceptance_links_pkey", "primary": true},
      {"cols": [{"col": "token_hash"}], "name": "bid_acceptance_links_token_hash_key"},
      {"cols": [{"col": "bid_id"}], "name": "bid_acceptance_one_decision", "where": [{"col": "decision", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["version_id"], "onDelete": "cascade", "ref": "bid_versions", "refCols": ["id"]},
      {"cols": ["bid_email_id"], "onDelete": "cascade", "ref": "bid_emails", "refCols": ["id"]},
      {"cols": ["tenant_id", "bid_id"], "onDelete": "cascade", "ref": "staffing_bids", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "bid_id"}, {"col": "created_at", "desc": true}], "name": "bid_acceptance_links_bid"},
    ],
    checks: [
      "CHECK ((length(token_hash) = 64))",
      "CHECK ((length(signer_name) <= 120))",
      "CHECK ((length(signer_title) <= 120))",
      "CHECK ((length(signature) <= 120))",
      "CHECK ((length(decline_reason) <= 1000))",
      "CHECK (((decision IS NULL) = (decided_at IS NULL)))",
    ],
  },
  bid_emails: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      bid_id: {"required": true, "type": "uuid"},
      cancelled_at: {"type": "timestamp"},
      cc: {"default": {"json": []}, "required": true, "type": "string[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      email_message_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      message: {"required": true, "type": "string"},
      send_at: {"required": true, "type": "timestamp"},
      subject: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_email: {"required": true, "type": "citext"},
      version_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bid_emails_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["version_id"], "onDelete": "cascade", "ref": "bid_versions", "refCols": ["id"]},
      {"cols": ["tenant_id", "bid_id"], "onDelete": "cascade", "ref": "staffing_bids", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "bid_id"}, {"col": "created_at", "desc": true}], "name": "bid_emails_bid"},
    ],
    checks: [],
  },
  bid_lines: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      bid_id: {"required": true, "type": "uuid"},
      bill_monthly: {"scale": 2, "type": "decimal"},
      designation_id: {"type": "uuid"},
      headcount: {"required": true, "type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      location: {"type": "string"},
      notes: {"type": "string"},
      pay_monthly: {"required": true, "scale": 2, "type": "decimal"},
      role_title: {"required": true, "type": "string"},
      seq: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bid_lines_pkey", "primary": true},
      {"cols": [{"col": "bid_id"}, {"col": "seq"}], "name": "bid_lines_bid_id_seq_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "bid_id"], "onDelete": "cascade", "ref": "staffing_bids", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "designation_id"], "onDelete": "no_action", "ref": "designations", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((bill_monthly > (0)::numeric))",
      "CHECK (((length(role_title) >= 2) AND (length(role_title) <= 120)))",
      "CHECK (((headcount >= 1) AND (headcount <= 10000)))",
      "CHECK ((pay_monthly > (0)::numeric))",
    ],
  },
  bid_rate_cards: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      client_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      currency: {"default": "INR", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      lines: {"required": true, "type": "json"},
      name: {"required": true, "type": "string"},
      notes: {"default": "", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bid_rate_cards_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bid_rate_cards_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "bid_rate_cards_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "client_id"], "onDelete": "no_action", "ref": "clients", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 80)))",
      "CHECK ((currency ~ '^[A-Z]{3}$'::text))",
      "CHECK ((length(notes) <= 1000))",
      "CHECK (((jsonb_typeof(lines) = 'array'::text) AND ((jsonb_array_length(lines) >= 1) AND (jsonb_array_length(lines) <= 100))))",
    ],
  },
  bid_templates: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      cover_note: {"default": "", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_default: {"default": false, "required": true, "type": "bool"},
      name: {"required": true, "type": "string"},
      on_cost_pct: {"default": 13, "required": true, "scale": 2, "type": "decimal"},
      overhead_pct: {"default": 5, "required": true, "scale": 2, "type": "decimal"},
      target_margin_pct: {"default": 18, "required": true, "scale": 2, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
      terms: {"default": "", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      validity_days: {"default": 30, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bid_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bid_templates_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "bid_templates_name", "where": [{"col": "archived_at", "op": "null"}]},
      {"cols": [{"col": "tenant_id"}], "name": "bid_templates_one_default", "where": [{"col": "is_default", "op": "true"}, {"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 80)))",
      "CHECK (((validity_days >= 1) AND (validity_days <= 180)))",
      "CHECK (((on_cost_pct >= (0)::numeric) AND (on_cost_pct <= 999.99)))",
      "CHECK (((overhead_pct >= (0)::numeric) AND (overhead_pct <= 999.99)))",
      "CHECK (((target_margin_pct >= (0)::numeric) AND (target_margin_pct < (100)::numeric)))",
    ],
  },
  bid_versions: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      bid_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      event: {"enum": ["submitted", "sent"], "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      pdf_storage_key: {"type": "string"},
      pricing: {"required": true, "type": "json"},
      snapshot: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bid_versions_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "bid_id"], "onDelete": "cascade", "ref": "staffing_bids", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "bid_id"}, {"col": "created_at", "desc": true}], "name": "bid_versions_bid"},
    ],
    checks: [],
  },
  business_units: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "business_units_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "business_units_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name"}], "name": "business_units_tenant_id_name_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code", "fold": "lower"}], "name": "business_units_code", "where": [{"col": "code", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
    ],
  },
  candidate_activities: {
    // Candidate CRM activity history: calls, emails, messages, meetings and interviews a recruiter logs, and what
    // SampCrew records itself (stage changes, documents, follow-ups, imports, job applications). Never rewritten.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      // Logged by hand (call, email ...) or recorded by SampCrew.
      automatic: {"default": false, "required": true, "type": "bool"},
      candidate_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      // Kind-specific facts: from/to stage, document id, follow-up id, job, interviewer, mode ...
      detail: {"default": {"json": {}}, "required": true, "type": "json"},
      duration_minutes: {"type": "int"},
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      occurred_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      outcome: {"type": "string"},
      remarks: {"type": "string"},
      subject: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_activities_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "candidate_activities_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_id"}, {"col": "occurred_at", "desc": true}], "name": "candidate_activities_candidate"},
      {"cols": [{"col": "tenant_id"}, {"col": "occurred_at", "desc": true}], "name": "candidate_activities_recent"},
    ],
    checks: [
      "CHECK ((length(remarks) <= 5000))",
    ],
  },
  candidate_crm_access: {
    // Super Workspace's switch for Candidate CRM per HR Workspace (key = its id) or for the company-wide HR team
    // (key = 'central'), and the extra powers given. Switching off hides the CRM; no candidate data is removed.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      caps: {"default": {"json": []}, "required": true, "type": "string[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      enabled: {"default": false, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_crm_access_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "candidate_crm_access_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  candidate_crm_settings: {
    // One per company: the CRM pipeline stages, candidate sources, retention and duplicate rules Super Workspace set,
    // and the next candidate number (CAN-000124).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      match_fields: {"default": {"json": ["email", "phone", "candidate_code"]}, "required": true, "type": "string[]"},
      next_number: {"default": 1, "required": true, "type": "int"},
      retention_days: {"type": "int"},
      // [{ key, label, active }]; empty: the built-in list.
      sources: {"default": {"json": []}, "required": true, "type": "json"},
      // [{ key, label, kind, active, position, system }]; empty: the built-in pipeline.
      stages: {"default": {"json": []}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_crm_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "candidate_crm_settings_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  candidate_exports: {
    // Every Candidate CRM export: who, what scope and filters, which columns and how many candidates.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      columns: {"default": {"json": []}, "required": true, "type": "string[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      filters: {"default": {"json": {}}, "required": true, "type": "json"},
      format: {"enum": ["xlsx", "csv"], "required": true, "type": "string"},
      hr_workspace_ids: {"default": {"json": []}, "required": true, "type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      rows: {"default": 0, "required": true, "type": "int"},
      scope: {"enum": ["all", "filtered", "selected"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_exports_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "candidate_exports_recent"},
    ],
    checks: [],
  },
  candidate_follow_ups: {
    // Candidate CRM follow-ups: what to do, when, by whom, its reminder, and how it ended.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      assigned_membership_id: {"type": "uuid"},
      // Set when the follow-up was scheduled from Career Enquiry (reminders link to the application).
      career_application_id: {"type": "uuid"},
      candidate_id: {"required": true, "type": "uuid"},
      completed_at: {"type": "timestamp"},
      completed_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      due_at: {"required": true, "type": "timestamp"},
      // Sent "due today" and "overdue" notices, so each goes out once.
      due_notified_at: {"type": "timestamp"},
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      notes: {"type": "string"},
      outcome: {"type": "string"},
      overdue_notified_at: {"type": "timestamp"},
      priority: {"default": "medium", "enum": ["low", "medium", "high", "urgent"], "required": true, "type": "string"},
      reason: {"type": "string"},
      reminded_at: {"type": "timestamp"},
      reminder_minutes: {"type": "int"},
      status: {"default": "pending", "enum": ["pending", "completed", "rescheduled", "missed", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"default": "general", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_follow_ups_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "candidate_follow_ups_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "assigned_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "due_at"}], "name": "candidate_follow_ups_due"},
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_id"}, {"col": "due_at"}], "name": "candidate_follow_ups_candidate"},
    ],
    checks: [
      "CHECK ((length(notes) <= 3000))",
    ],
  },
  candidate_import_templates: {
    // Saved column mappings for Candidate CRM imports, reused for files with the same columns.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      mapping: {"default": {"json": {}}, "required": true, "type": "json"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_import_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "hr_workspace_id", "nullEqual": true}, {"col": "name", "fold": "lower"}], "name": "candidate_import_templates_name"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  candidate_imports: {
    // Each Candidate CRM import: the uploaded file (kept for the error report), its columns and rows as read, the
    // mapping, the check result, what happened to each row, and the counts.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      completed_at: {"type": "timestamp"},
      counts: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      duplicate_action: {"type": "string"},
      file_name: {"required": true, "type": "string"},
      headers: {"default": {"json": []}, "required": true, "type": "string[]"},
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      mapping: {"default": {"json": {}}, "required": true, "type": "json"},
      // [{ row, status: created|updated|skipped|failed|duplicate, candidateId?, errors?, matchId? }]
      results: {"default": {"json": []}, "required": true, "type": "json"},
      rows: {"default": {"json": []}, "required": true, "type": "json"},
      status: {"default": "uploaded", "enum": ["uploaded", "checked", "completed", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_imports_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "candidate_imports_recent"},
    ],
    checks: [],
  },
  candidate_references: {
    // Who referred or vouches for a candidate (Candidate CRM > Reference). Kept apart from the candidate's source.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      candidate_id: {"required": true, "type": "uuid"},
      company: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      details: {"type": "string"},
      email: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"type": "string"},
      phone: {"type": "string"},
      relationship: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_references_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "candidate_references_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_id"}], "name": "candidate_references_candidate"},
    ],
    checks: [
      "CHECK ((length(details) <= 2000))",
    ],
  },
  candidate_files: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      candidate_id: {"required": true, "type": "uuid"},
      content_type: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      file_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "resume", "enum": ["resume", "other", "cover_letter", "education", "experience_letter", "portfolio", "certification", "previous_employment"], "required": true, "type": "string"},
      // Candidate CRM: the document's own name and notes, its version (a replacement is the next version of the same
      // document, the earlier file kept), and when it was deleted (the row stays for the history; the file is removed).
      deleted_at: {"type": "timestamp"},
      deleted_by_membership_id: {"type": "uuid"},
      name: {"type": "string"},
      notes: {"type": "string"},
      replaces_file_id: {"type": "uuid"},
      sha256: {"required": true, "type": "string"},
      size_bytes: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      superseded_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      uploaded_by_membership_id: {"type": "uuid"},
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_files_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "candidate_files_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((size_bytes > 0))",
    ],
  },
  candidate_notes: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      application_id: {"type": "uuid"},
      author_membership_id: {"type": "uuid"},
      // Candidate CRM: the activity the remark came from, the level and HR Workspace it was written in.
      activity_id: {"type": "uuid"},
      author_hr_workspace_id: {"type": "uuid"},
      author_level: {"enum": ["super", "hr", "employee"], "type": "string"},
      body: {"required": true, "type": "string"},
      candidate_id: {"required": true, "type": "uuid"},
      category: {"default": "general", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Seen only by Super Workspace and HR Workspaces given "restricted remarks".
      restricted: {"default": false, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidate_notes_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "candidate_notes_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "author_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(body) >= 1) AND (length(body) <= 10000)))",
    ],
  },
  candidates: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      // The data import that created it, if any.
      source_import_id: {"type": "uuid"},
      anonymized_at: {"type": "timestamp"},
      consent_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      consent_basis: {"enum": ["candidate_consent", "recruiter_confirmed"], "required": true, "type": "string"},
      // Candidate CRM (contracts candidate-crm.ts). The ATS candidate is the one candidate record; these add its CRM
      // profile. Searched fields are columns; each form section's other answers are kept together as JSON.
      assigned_recruiter_membership_id: {"type": "uuid"},
      // CAN-000124: a running number per company, given when the record is created (or first opened in the CRM).
      candidate_code: {"type": "string"},
      city: {"type": "string"},
      comp_basis: {"enum": ["annual", "monthly", "hourly"], "type": "string"},
      comp_currency: {"type": "string"},
      // { currentFixed, currentVariable, currentMonthly, expectedFixed, expectedVariable, expectedMonthly, negotiable, minimumAcceptable }
      compensation: {"default": {"json": {}}, "required": true, "type": "json"},
      country_code: {"type": "string"},
      crm_archived_at: {"type": "timestamp"},
      // The HR Workspace that owns the record; null: the Super Workspace and company-wide HR.
      crm_hr_workspace_id: {"type": "uuid"},
      // Other HR Workspaces Super Workspace shared the record with.
      crm_shared_hr_workspace_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      // Career Enquiry: a website applicant not yet moved into the Candidate CRM (hidden from the CRM until then).
      career_only: {"default": false, "required": true, "type": "bool"},
      crm_source: {"type": "string"},
      crm_stage: {"type": "string"},
      crm_stage_entered_at: {"type": "timestamp"},
      current_ctc: {"scale": 2, "type": "decimal"},
      department_name: {"type": "string"},
      expected_ctc: {"scale": 2, "type": "decimal"},
      industry: {"type": "string"},
      // Recruiter remark fields (reason for change, assessments, interest level ...); restricted ones need the sensitive power.
      insights: {"default": {"json": {}}, "required": true, "type": "json"},
      job_role: {"type": "string"},
      // { linkedin, portfolio, website, github, behance, dribbble, blog, other: [{ label, url }] }
      links: {"default": {"json": {}}, "required": true, "type": "json"},
      middle_name: {"type": "string"},
      next_follow_up_at: {"type": "timestamp"},
      // { period, value, unit, servingNotice, lastWorkingDay, immediateJoiner, availableFrom }
      notice: {"default": {"json": {}}, "required": true, "type": "json"},
      notice_days: {"type": "int"},
      // Gender, date of birth, address, contact preferences, languages ... (sensitive keys need the sensitive power).
      personal: {"default": {"json": {}}, "required": true, "type": "json"},
      photo_storage_key: {"type": "string"},
      preferences: {"default": {"json": {}}, "required": true, "type": "json"},
      // Previous company, skills by kind, qualifications, summary ...
      professional: {"default": {"json": {}}, "required": true, "type": "json"},
      profession: {"type": "string"},
      reference_types: {"default": {"json": []}, "required": true, "type": "string[]"},
      relevant_experience_months: {"type": "int"},
      // Every skill (primary, secondary, technical, soft), lower-cased, for search.
      skills: {"default": {"json": []}, "required": true, "type": "string[]"},
      state: {"type": "string"},
      total_experience_months: {"type": "int"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      current_company: {"type": "string"},
      current_title: {"type": "string"},
      email: {"type": "string"},
      first_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_activity_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      last_name: {"default": "", "required": true, "type": "string"},
      location_text: {"type": "string"},
      phone: {"type": "string"},
      privacy_notice_version: {"type": "int"},
      profile_url: {"type": "string"},
      referred_by_membership_id: {"type": "uuid"},
      source: {"enum": ["career_site", "referral", "agency", "sourced", "manual"], "required": true, "type": "string"},
      source_detail: {"type": "string"},
      tags: {"default": {"json": []}, "required": true, "type": "string[]"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "candidates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "candidates_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "email"}], "name": "candidates_email", "where": [{"col": "anonymized_at", "op": "null"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_code"}], "name": "candidates_code", "where": [{"col": "candidate_code", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "referred_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "assigned_recruiter_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "crm_hr_workspace_id"], "onDelete": "no_action", "ref": "hr_workspaces", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "candidates_name", "skip": "col: lower(((first_name || ' '::text) || last_name))"},
      {"cols": [{"col": "tenant_id"}, {"col": "crm_hr_workspace_id"}, {"col": "crm_stage"}], "name": "candidates_crm_stage"},
      {"cols": [{"col": "tenant_id"}, {"col": "assigned_recruiter_membership_id"}], "name": "candidates_crm_recruiter"},
      {"cols": [{"col": "tenant_id"}, {"col": "phone"}], "name": "candidates_phone"},
      {"cols": [{"col": "tenant_id"}, {"col": "next_follow_up_at"}], "name": "candidates_next_follow_up"},
    ],
    checks: [
      "CHECK ((length(last_name) <= 80))",
      "CHECK (((length(first_name) >= 1) AND (length(first_name) <= 80)))",
      "CHECK (((email = lower(email)) AND (length(email) <= 254)))",
      "CHECK (((anonymized_at IS NOT NULL) OR (email IS NOT NULL) OR (phone IS NOT NULL)))",
    ],
  },
  career_access: {
    // Career Enquiry: Super Workspace's switch per HR Workspace (key = its id) or the company-wide HR team
    // (key = 'central'): on or off, all its applications or only those assigned to the person, and the powers given.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      caps: {"default": {"json": []}, "required": true, "type": "string[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      enabled: {"default": false, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      scope: {"default": "all", "enum": ["all", "assigned"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_access_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "career_access_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  career_application_events: {
    // Career Enquiry history: received, every status change (from, to, who, when, why), assignments, calls,
    // emails, interviews, notes, CV stored, moved to Candidate CRM, and website syncs. Never rewritten.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      actor_membership_id: {"type": "uuid"},
      application_id: {"required": true, "type": "uuid"},
      comment: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"default": {"json": {}}, "required": true, "type": "json"},
      from_stage: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_stage: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_application_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "application_id"}, {"col": "created_at"}], "name": "career_application_events_app"},
    ],
    checks: [],
  },
  career_applications: {
    // Career Enquiry: one job application or career enquiry sent from the company's website, linked to the one
    // candidate record (candidates). `fields` keeps what the website sent, mapped to SampCrew's names; `extra`
    // keeps other fields the website sent, shown as they came. Nothing is filled in that the candidate did not give.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      assigned_hr_membership_id: {"type": "uuid"},
      assigned_recruiter_membership_id: {"type": "uuid"},
      candidate_id: {"required": true, "type": "uuid"},
      code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The CRM remark holding the whole application, written once when it was added to Candidate CRM.
      crm_summary_note_id: {"type": "uuid"},
      cv_file_id: {"type": "uuid"},
      // none: the website sent no CV; pending: being fetched from the website; stored; failed (retried).
      cv_state: {"default": "none", "enum": ["none", "pending", "stored", "failed"], "required": true, "type": "string"},
      department: {"type": "string"},
      document_file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      extra: {"default": {"json": []}, "required": true, "type": "json"},
      external_id: {"type": "string"},
      fields: {"default": {"json": {}}, "required": true, "type": "json"},
      hr_workspace_id: {"type": "uuid"},
      integration_id: {"type": "uuid"},
      kind: {"default": "application", "enum": ["application", "enquiry"], "required": true, "type": "string"},
      last_activity_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      moved_to_crm_at: {"type": "timestamp"},
      moved_to_crm_by_membership_id: {"type": "uuid"},
      next_follow_up_at: {"type": "timestamp"},
      // Website ids of later submissions kept on this application (the same person, the same open position).
      other_external_ids: {"default": {"json": []}, "required": true, "type": "string[]"},
      position: {"type": "string"},
      resubmissions: {"default": 0, "required": true, "type": "int"},
      source: {"default": "website", "required": true, "type": "string"},
      stage: {"default": "new_application", "required": true, "type": "string"},
      stage_entered_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      submitted_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Last status sent to the website, and when.
      website_stage: {"type": "string"},
      website_synced_at: {"type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_applications_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "career_applications_code"},
      {"cols": [{"col": "tenant_id"}, {"col": "integration_id"}, {"col": "external_id"}], "name": "career_applications_external", "where": [{"col": "external_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "candidate_id"], "onDelete": "cascade", "ref": "candidates", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "submitted_at", "desc": true}], "name": "career_applications_recent"},
      {"cols": [{"col": "tenant_id"}, {"col": "stage"}], "name": "career_applications_stage"},
      {"cols": [{"col": "tenant_id"}, {"col": "candidate_id"}], "name": "career_applications_candidate"},
    ],
    checks: [],
  },
  career_integrations: {
    // Career Enquiry: the company's website connection. The website's API key is kept only as a hash; the webhook
    // secret SampCrew signs status updates with is encrypted with the field key. Neither is ever sent to a browser
    // after the moment it is created.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      api_key_hash: {"type": "string"},
      api_key_hint: {"type": "string"},
      api_key_created_at: {"type": "timestamp"},
      auto_move_to_crm: {"default": false, "required": true, "type": "bool"},
      candidate_acknowledgement: {"default": false, "required": true, "type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      default_hr_membership_id: {"type": "uuid"},
      default_hr_workspace_id: {"type": "uuid"},
      default_recruiter_membership_id: {"type": "uuid"},
      enabled: {"default": true, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      last_error_at: {"type": "timestamp"},
      // Field names of the last payload received, to help with mapping (names only, never values).
      last_fields: {"default": {"json": []}, "required": true, "type": "string[]"},
      last_received_at: {"type": "timestamp"},
      last_success_at: {"type": "timestamp"},
      last_test: {"type": "json"},
      // Fetching from the website (1 December 2026): the website's read key (careers:read only, encrypted with the
      // field key, never sent to a browser), when the last fetch ran and what it found, and the newest application
      // seen so far, so each fetch reads only what is new.
      last_pull: {"type": "json"},
      last_pull_at: {"type": "timestamp"},
      last_pull_ok_at: {"type": "timestamp"},
      mapping: {"default": {"json": {}}, "required": true, "type": "json"},
      notify_on_new: {"default": true, "required": true, "type": "bool"},
      notify_super_workspace: {"default": true, "required": true, "type": "bool"},
      pull_base_url: {"type": "string"},
      pull_enabled: {"default": false, "required": true, "type": "bool"},
      pull_key_enc: {"type": "string"},
      pull_key_hint: {"type": "string"},
      pull_key_saved_at: {"type": "timestamp"},
      pull_since: {"type": "timestamp"},
      pulled_count: {"default": 0, "required": true, "type": "int"},
      received_count: {"default": 0, "required": true, "type": "int"},
      send_status_updates: {"default": true, "required": true, "type": "bool"},
      status_webhook_url: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
      webhook_secret_enc: {"type": "string"},
      website_name: {"required": true, "type": "string"},
      website_url: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_integrations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "career_integrations_tenant"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  career_interviews: {
    // Career Enquiry interviews: when, how (telephonic, video, in person), with whom, the link or place, and how it
    // ended. Reminders go to the interviewer and the assigned HR an hour before.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      application_id: {"required": true, "type": "uuid"},
      cancel_reason: {"type": "string"},
      candidate_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      duration_minutes: {"default": 45, "required": true, "type": "int"},
      feedback: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      interviewer_membership_id: {"type": "uuid"},
      interviewer_name: {"type": "string"},
      location: {"type": "string"},
      meeting_link: {"type": "string"},
      notes: {"type": "string"},
      reminded_at: {"type": "timestamp"},
      reschedule_count: {"default": 0, "required": true, "type": "int"},
      starts_at: {"required": true, "type": "timestamp"},
      status: {"default": "scheduled", "enum": ["scheduled", "completed", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"enum": ["telephonic", "video", "in_person"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_interviews_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "starts_at"}], "name": "career_interviews_upcoming"},
      {"cols": [{"col": "tenant_id"}, {"col": "application_id"}], "name": "career_interviews_app"},
    ],
    checks: [],
  },
  career_notes: {
    // Career Enquiry notes on an application: internal notes, and recruitment comments (carried into the Candidate
    // CRM as remarks when the candidate moves there).
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      application_id: {"required": true, "type": "uuid"},
      author_membership_id: {"type": "uuid"},
      body: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      crm_note_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "internal", "enum": ["internal", "comment"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_notes_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "application_id"}], "name": "career_notes_app"},
    ],
    checks: [],
  },
  career_settings: {
    // Career Enquiry, one per company: the recruitment pipeline (empty: the twelve default stages) and the next
    // application number (CE-000124).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      next_number: {"default": 1, "required": true, "type": "int"},
      stages: {"default": {"json": []}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "career_settings_tenant"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  career_sync_jobs: {
    // Career Enquiry sync log and queue, in three directions: inbound (an application the website sent, kept so a
    // failed one can be processed again), cv (fetching a CV or document from the website's signed link) and
    // outbound (a status update for the website). Failed work is retried on a back-off, then marked failed.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      application_id: {"type": "uuid"},
      attempts: {"default": 0, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      direction: {"enum": ["inbound", "cv", "outbound"], "required": true, "type": "string"},
      done_at: {"type": "timestamp"},
      external_id: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      integration_id: {"type": "uuid"},
      last_error: {"type": "string"},
      last_status_code: {"type": "int"},
      locked_until: {"type": "timestamp"},
      next_attempt_at: {"type": "timestamp"},
      payload: {"default": {"json": {}}, "required": true, "type": "json"},
      status: {"default": "pending", "enum": ["pending", "running", "succeeded", "failed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      // How an inbound application arrived: push (the website sent it) or fetch (SampCrew read it from the website).
      via: {"enum": ["push", "fetch"], "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "career_sync_jobs_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "status"}, {"col": "next_attempt_at"}], "name": "career_sync_jobs_due"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "career_sync_jobs_recent"},
    ],
    checks: [],
  },
  career_sites: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      enabled: {"default": false, "required": true, "type": "bool"},
      headline: {"required": true, "type": "string"},
      intro: {"default": "", "required": true, "type": "string"},
      privacy_notice: {"required": true, "type": "string"},
      privacy_notice_version: {"default": 1, "required": true, "type": "int"},
      retention_days: {"default": 365, "required": true, "type": "int"},
      slug: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "career_sites_pkey", "primary": true},
      {"cols": [{"col": "slug"}], "name": "career_sites_slug"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((slug ~ '^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$'::text) AND ((length(slug) >= 3) AND (length(slug) <= 40))))",
      "CHECK (((length(headline) >= 2) AND (length(headline) <= 120)))",
      "CHECK ((length(intro) <= 2000))",
      "CHECK (((length(privacy_notice) >= 40) AND (length(privacy_notice) <= 4000)))",
      "CHECK (((retention_days >= 30) AND (retention_days <= 1825)))",
    ],
  },
  client_contacts: {
    // People at a client (staffing bids): added by hand or imported. Never deleted while bids may mention them: archived.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      client_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      email: {"type": "citext"},
      first_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_primary: {"default": false, "required": true, "type": "bool"},
      job_title: {"type": "string"},
      last_name: {"default": "", "required": true, "type": "string"},
      notes: {"type": "string"},
      phone: {"type": "string"},
      source_import_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "client_contacts_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "client_contacts_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "client_id"}, {"col": "email", "fold": "lower"}], "name": "client_contacts_email", "where": [{"col": "email", "op": "notnull"}, {"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "client_id"], "onDelete": "cascade", "ref": "clients", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "client_contacts_client", "cols": [{"col": "tenant_id"}, {"col": "client_id"}]},
    ],
    checks: [
      "CHECK (((length(first_name) >= 1) AND (length(first_name) <= 80)))",
    ],
  },
  clients: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      // The data import that created it, if any.
      source_import_id: {"type": "uuid"},
      address: {"type": "string"},
      archived_at: {"type": "timestamp"},
      contact_email: {"type": "citext"},
      contact_name: {"type": "string"},
      contact_phone: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      currency: {"default": "INR", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      industry: {"type": "string"},
      legal_name: {"type": "string"},
      name: {"required": true, "type": "string"},
      notes: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "clients_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "clients_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "clients_name"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 120)))",
    ],
  },
  company_values: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "company_values_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "company_values_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "company_values_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 60)))",
      "CHECK ((length(description) <= 300))",
    ],
  },
  course_assignments: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["course_assignments_guard"],
    columns: {
      assigned_by_membership_id: {"type": "uuid"},
      cancelled_reason: {"type": "string"},
      completed_by_membership_id: {"type": "uuid"},
      completed_on: {"type": "date"},
      completion_note: {"type": "string"},
      course_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      due_on: {"type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      expires_on: {"type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      path_id: {"type": "uuid"},
      // Learning modules: the published version this person works through (their record keeps it after later edits).
      version: {"type": "int"},
      version_id: {"type": "uuid"},
      // Per content item: {done, percent, openedAt, doneAt, bestPercent, passed, submission, attempts}.
      progress: {"default": {"json": {}}, "required": true, "type": "json"},
      progress_percent: {"default": 0, "required": true, "type": "int"},
      score_percent: {"type": "decimal", "scale": 1},
      passed: {"type": "bool"},
      time_spent_seconds: {"default": 0, "required": true, "type": "int"},
      last_activity_at: {"type": "timestamp"},
      completed_at: {"type": "timestamp"},
      certificate_no: {"type": "string"},
      // Which assignment (module audience) enrolled the person, if any.
      audience_assignment_id: {"type": "uuid"},
      due_soon_notified_at: {"type": "timestamp"},
      overdue_notified_at: {"type": "timestamp"},
      // The plain stage shown everywhere (learningStage in contracts), when the learning items were all done, and
      // the reminders already sent for a waiting assessment and for a retake.
      stage: {"default": "not_started", "enum": ["not_started", "in_progress", "learning_completed", "assessment_pending", "submitted", "passed", "failed", "completed", "overdue", "cancelled"], "required": true, "type": "string"},
      content_done_at: {"type": "timestamp"},
      assessment_reminded_at: {"type": "timestamp"},
      retake_reminded_at: {"type": "timestamp"},
      // Migration 0361: what the assigner chose for these people: start date, mandatory, priority, reminders, tries
      // allowed on each assessment (null: the assessment's own setting) and a note to them.
      starts_on: {"type": "date"},
      mandatory: {"default": true, "required": true, "type": "bool"},
      priority: {"enum": ["low", "normal", "high", "urgent"], "type": "string"},
      reminders_off: {"default": false, "required": true, "type": "bool"},
      remind_days: {"type": "int"},
      max_attempts: {"type": "int"},
      assign_note: {"type": "string"},
      source: {"enum": ["assigned", "self_enrolled", "audience"], "required": true, "type": "string"},
      started_at: {"type": "timestamp"},
      status: {"default": "assigned", "enum": ["assigned", "in_progress", "completed", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "course_assignments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "course_assignments_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "course_id"}], "name": "course_assignments_open", "where": [{"col": "status", "op": "in", "value": ["assigned", "in_progress"]}]},
    ],
    fks: [
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "course_id"], "onDelete": "no_action", "ref": "courses", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "path_id"], "onDelete": "no_action", "ref": "learning_paths", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "assigned_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "completed_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "status"}], "name": "course_assignments_employee"},
    ],
    checks: [
      "CHECK ((length(completion_note) <= 1000))",
      "CHECK (((status <> 'completed'::text) OR (completed_on IS NOT NULL)))",
    ],
  },
  courses: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      category: {"default": "", "required": true, "type": "string"},
      content_url: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      description: {"default": "", "required": true, "type": "string"},
      duration_minutes: {"type": "int"},
      format: {"enum": ["online", "video", "document", "classroom", "audio", "text", "presentation", "external", "mixed"], "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      self_enrol: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      validity_months: {"type": "int"},
      // Learning modules (packages/contracts/src/learning.ts). A course made before them is a published module whose
      // one item is its link (migration 0070).
      status: {"default": "published", "enum": ["draft", "scheduled", "published", "archived"], "required": true, "type": "string"},
      short_description: {"default": "", "required": true, "type": "string"},
      topic: {"default": "", "required": true, "type": "string"},
      skill_names: {"default": {"json": []}, "required": true, "type": "string[]"},
      difficulty: {"default": "beginner", "enum": ["beginner", "intermediate", "advanced", "expert", "custom"], "required": true, "type": "string"},
      custom_difficulty: {"type": "string"},
      language: {"default": "English", "required": true, "type": "string"},
      tags: {"default": {"json": []}, "required": true, "type": "string[]"},
      cover_file_id: {"type": "uuid"},
      creator_name: {"type": "string"},
      creator_designation: {"type": "string"},
      // The level it was created from, and for an HR Workspace the one that owns it (null: the whole company).
      creator_level: {"default": "super", "enum": ["super", "hr"], "required": true, "type": "string"},
      owner_hr_workspace_id: {"type": "uuid"},
      // The working copy: content items as being edited. Learners use the published version (learning_module_versions).
      blocks: {"default": {"json": []}, "required": true, "type": "json"},
      unpublished_changes: {"default": false, "required": true, "type": "bool"},
      version: {"default": 0, "required": true, "type": "int"},
      published_version_id: {"type": "uuid"},
      published_at: {"type": "timestamp"},
      published_by_membership_id: {"type": "uuid"},
      publish_at: {"type": "timestamp"},
      scheduled_by_membership_id: {"type": "uuid"},
      certificate: {"default": false, "required": true, "type": "bool"},
      default_due_days: {"type": "int"},
      updated_by_membership_id: {"type": "uuid"},
      // The simple Learning studio (migration 0360): learning objectives, where the material comes from, the task
      // priority, and whether quizzes and assignments wait until the learning items are done.
      objectives: {"default": {"json": []}, "required": true, "type": "string[]"},
      source_name: {"type": "string"},
      source_url: {"type": "string"},
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "required": true, "type": "string"},
      gate_assessment: {"default": false, "required": true, "type": "bool"},
      // Migration 0361: how to take the training, and the date after which nobody new is assigned it.
      instructions: {"default": "", "required": true, "type": "string"},
      expires_on: {"type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "courses_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "courses_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "title", "fold": "lower"}], "name": "courses_title", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 160)))",
      "CHECK ((length(description) <= 4000))",
      "CHECK (((content_url ~ '^https://'::text) AND (length(content_url) <= 500)))",
      "CHECK (((duration_minutes >= 1) AND (duration_minutes <= 10000)))",
      "CHECK (((validity_months >= 1) AND (validity_months <= 120)))",
      "CHECK ((length(category) <= 60))",
    ],
  },
  delete_batches: {
    // Recently deleted (1 December 2026): one row per password-confirmed delete (or bulk delete) of a workspace, with
    // who did it and until when it can be restored. Its rows are in deleted_items; its files are removed when it is
    // purged. Added by 0450.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      label: {"required": true, "type": "string"},
      area: {"type": "string"},
      kind: {"type": "string"},
      source: {"default": "delete", "enum": ["delete", "bulk", "fields"], "required": true, "type": "string"},
      level: {"enum": ["super", "hr", "employee"], "type": "string"},
      deleted_by_membership_id: {"type": "uuid"},
      deleted_by_name: {"type": "string"},
      deleted_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      expires_at: {"required": true, "type": "timestamp"},
      status: {"default": "in_bin", "enum": ["in_bin", "restored", "purged"], "required": true, "type": "string"},
      items: {"default": 0, "required": true, "type": "int"},
      summary: {"default": {"json": {}}, "required": true, "type": "json"},
      files: {"default": {"json": []}, "required": true, "type": "string[]"},
      restored_at: {"type": "timestamp"},
      restored_by_membership_id: {"type": "uuid"},
      purged_at: {"type": "timestamp"},
      purged_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "delete_batches_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "deleted_at", "desc": true}], "name": "delete_batches_recent"},
      {"cols": [{"col": "status"}, {"col": "expires_at"}], "name": "delete_batches_expiry"},
    ],
    checks: [],
  },
  deleted_items: {
    // Recently deleted (1 December 2026): what one delete did to one row, so it can be put back. op removed keeps the
    // whole row, changed the fields as they were, inserted the id of a row it added. Written only by the database
    // layer (packages/db recycle.ts), read back by a restore. Added by 0450.
    access: "tenant", grants: ["delete", "insert", "select"], touch: false,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      batch_id: {"required": true, "type": "uuid"},
      tx_order: {"default": 0, "required": true, "type": "int"},
      seq: {"default": 0, "required": true, "type": "int"},
      table_name: {"required": true, "type": "string"},
      op: {"enum": ["removed", "changed", "inserted"], "required": true, "type": "string"},
      row_id: {"type": "json"},
      doc: {"type": "json"},
      missing: {"type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "deleted_items_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "batch_id"}], "name": "deleted_items_batch"},
    ],
    checks: [],
  },
  departments: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["departments_no_cycle"],
    columns: {
      archived_at: {"type": "timestamp"},
      business_unit_id: {"type": "uuid"},
      code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      head_membership_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"type": "uuid"},
      name: {"required": true, "type": "string"},
      parent_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "departments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "departments_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code", "fold": "lower"}], "name": "departments_code", "where": [{"col": "code", "op": "notnull"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "parent_id", "nullEqual": true}, {"col": "name", "fold": "lower"}], "name": "departments_name_per_parent", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "parent_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "business_unit_id"], "onDelete": "no_action", "ref": "business_units", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "head_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "parent_id"}], "name": "departments_parent"},
    ],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
      "CHECK (((parent_id IS NULL) OR (parent_id <> id)))",
    ],
  },
  designations: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      // The function it belongs to (Master data > Job titles), such as Technology or Sales.
      category: {"type": "string"},
      code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      level: {"type": "int"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "designations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "designations_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "designations_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((level >= 0) AND (level <= 100)))",
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
    ],
  },
  device_ingest_log: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      accepted: {"default": 0, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"type": "string"},
      device_id: {"required": true, "type": "uuid"},
      duplicates: {"default": 0, "required": true, "type": "int"},
      id: {"identity": true, "required": true, "type": "int"},
      kind: {"enum": ["handshake", "attlog", "operlog", "command_result", "rejected", "simulated", "device_api", "heartbeat"], "required": true, "type": "string"},
      records: {"default": 0, "required": true, "type": "int"},
      rejected: {"default": 0, "required": true, "type": "int"},
      remote_ip: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "device_ingest_log_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "device_id"], "onDelete": "cascade", "ref": "attendance_devices", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "device_id"}, {"col": "created_at", "desc": true}], "name": "device_ingest_log_device"},
    ],
    checks: [],
  },
  device_user_mappings: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      device_id: {"type": "uuid"},
      device_user_id: {"required": true, "type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "device_user_mappings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "device_id", "nullEqual": true}, {"col": "device_user_id"}], "name": "device_user_mappings_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "device_id"], "onDelete": "cascade", "ref": "attendance_devices", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "device_user_mappings_employee"},
    ],
    checks: [
      "CHECK ((device_user_id ~ '^[A-Za-z0-9_-]{1,32}$'::text))",
    ],
  },
  discipline_policies: {
    // The workspace's late-coming reminder and same-day leave penalty rules (one document, key "workspace").
    // See packages/contracts/src/discipline.ts.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"default": "workspace", "enum": ["workspace"], "required": true, "type": "string"},
      late: {"required": true, "type": "json"},
      // The first date automatic reminders may be sent for, so switching them on never reminds people about old days.
      late_since: {"type": "date"},
      same_day_leave: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "discipline_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "discipline_policies_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  comm_smtp_connections: {
    // Communication Settings (3 December 2026, migration 0500): one outgoing (SMTP) connection in the company's central
    // registry. Its sign-in (password, or OAuth refresh token) is in secrets_enc, encrypted with the field key; only
    // secret_hint is ever shown. owner_group says which workspace manages it: "super", "central" (company HR team) or
    // an HR Workspace id. is_default marks the company's default sending account (one at most).
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      email: {"required": true, "type": "citext"},
      display_name: {"default": "", "required": true, "type": "string"},
      provider: {"enum": ["microsoft365", "google", "zoho", "yahoo", "godaddy", "hostinger", "custom"], "required": true, "type": "string"},
      host: {"required": true, "type": "string"},
      port: {"required": true, "type": "int"},
      security: {"enum": ["starttls", "tls", "none"], "required": true, "type": "string"},
      auth_method: {"default": "password", "enum": ["password", "oauth2"], "required": true, "type": "string"},
      oauth_provider: {"enum": ["google", "microsoft"], "type": "string"},
      username: {"default": "", "required": true, "type": "string"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      secret_hint: {"type": "string"},
      reply_to: {"default": "", "required": true, "type": "string"},
      owner_group: {"default": "super", "required": true, "type": "string"},
      status: {"default": "active", "enum": ["active", "disabled", "suspended"], "required": true, "type": "string"},
      health: {"default": "unknown", "enum": ["ok", "failed", "unknown"], "required": true, "type": "string"},
      is_default: {"default": false, "required": true, "type": "bool"},
      // The last test or send: when, whether it worked, the plain-words reason and the server's own answer.
      last_check: {"type": "json"},
      last_success_at: {"type": "timestamp"},
      last_sent_at: {"type": "timestamp"},
      rate_limited_until: {"type": "timestamp"},
      // Where the record came from (migration from Email setup / Email connections), for the report and rollback.
      migrated_from: {"type": "string"},
      created_by: {"type": "uuid"},
      created_by_name: {"type": "string"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_smtp_connections_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "comm_smtp_connections_one_default", "where": [{"col": "is_default", "op": "true"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "owner_group"}], "name": "comm_smtp_connections_owner"},
      {"cols": [{"col": "tenant_id"}, {"col": "email"}], "name": "comm_smtp_connections_email"},
    ],
    checks: [],
  },
  comm_imap_connections: {
    // Communication Settings (migration 0500): one incoming (IMAP) connection, synced in the background by the API
    // (CommSyncService) every sync_frequency_min minutes, or on demand. folder_state keeps, per folder, the UIDVALIDITY
    // and the highest UID already fetched, so nothing is fetched or stored twice.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      email: {"required": true, "type": "citext"},
      provider: {"enum": ["microsoft365", "google", "zoho", "yahoo", "godaddy", "hostinger", "custom"], "required": true, "type": "string"},
      host: {"required": true, "type": "string"},
      port: {"required": true, "type": "int"},
      security: {"enum": ["tls", "starttls", "none"], "required": true, "type": "string"},
      auth_method: {"default": "password", "enum": ["password", "oauth2"], "required": true, "type": "string"},
      oauth_provider: {"enum": ["google", "microsoft"], "type": "string"},
      username: {"default": "", "required": true, "type": "string"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      secret_hint: {"type": "string"},
      owner_group: {"default": "super", "required": true, "type": "string"},
      status: {"default": "active", "enum": ["active", "disabled", "suspended"], "required": true, "type": "string"},
      health: {"default": "unknown", "enum": ["ok", "failed", "unknown"], "required": true, "type": "string"},
      sync_frequency_min: {"default": 15, "required": true, "type": "int"},
      sync_sent: {"default": true, "required": true, "type": "bool"},
      sync_status: {"default": "idle", "enum": ["idle", "syncing", "error"], "required": true, "type": "string"},
      folder_state: {"default": {"json": {}}, "required": true, "type": "json"},
      folders: {"default": {"json": []}, "required": true, "type": "json"},
      capabilities: {"default": {"json": []}, "required": true, "type": "string[]"},
      quota: {"type": "json"},
      last_check: {"type": "json"},
      last_success_at: {"type": "timestamp"},
      last_sync_at: {"type": "timestamp"},
      next_sync_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      sync_lease_until: {"type": "timestamp"},
      sync_failures: {"default": 0, "required": true, "type": "int"},
      last_received_at: {"type": "timestamp"},
      created_by: {"type": "uuid"},
      created_by_name: {"type": "string"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_imap_connections_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "owner_group"}], "name": "comm_imap_connections_owner"},
      {"cols": [{"col": "status"}, {"col": "next_sync_at"}], "name": "comm_imap_connections_due"},
    ],
    checks: [],
  },
  comm_accounts: {
    // Communication Settings (migration 0500): an email account (mailbox) people are given access to. It joins an
    // address with its SMTP connection (sending) and/or IMAP connection (receiving); either may be missing. Access
    // goes to the account (comm_access), never a copy of its password.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      email: {"required": true, "type": "citext"},
      display_name: {"default": "", "required": true, "type": "string"},
      provider: {"enum": ["microsoft365", "google", "zoho", "yahoo", "godaddy", "hostinger", "custom"], "required": true, "type": "string"},
      smtp_connection_id: {"type": "uuid"},
      imap_connection_id: {"type": "uuid"},
      sharing: {"default": "shared", "enum": ["shared", "private"], "required": true, "type": "string"},
      owner_group: {"default": "super", "required": true, "type": "string"},
      status: {"default": "active", "enum": ["active", "disabled", "suspended"], "required": true, "type": "string"},
      migrated_from: {"type": "string"},
      created_by: {"type": "uuid"},
      created_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_accounts_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "email"}], "name": "comm_accounts_email"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["smtp_connection_id"], "onDelete": "set_null", "ref": "comm_smtp_connections", "refCols": ["id"]},
      {"cols": ["imap_connection_id"], "onDelete": "set_null", "ref": "comm_imap_connections", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "owner_group"}], "name": "comm_accounts_owner"},
    ],
    checks: [],
  },
  comm_allocations: {
    // Communication Settings (migration 0500): which workspaces may use an email account ("super", "central" or an
    // HR Workspace id). An HR Workspace assigns only accounts allocated to it (or owned by it) to its people.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      account_id: {"required": true, "type": "uuid"},
      group_id: {"required": true, "type": "string"},
      allocated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_allocations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "group_id"}], "name": "comm_allocations_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["account_id"], "onDelete": "cascade", "ref": "comm_accounts", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "group_id"}], "name": "comm_allocations_group"},
    ],
    checks: [],
  },
  comm_access: {
    // Communication Settings (migration 0500): what one person may do with one email account (MAIL_PERMISSIONS keys),
    // or Read-Only Email Access, which the API enforces whatever else is ticked. Revoked rows are kept (status) so the
    // history stays; the permission-change history is in the audit trail and comm_activity.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      account_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      permissions: {"default": {"json": []}, "required": true, "type": "string[]"},
      read_only: {"default": false, "required": true, "type": "bool"},
      is_default_sender: {"default": false, "required": true, "type": "bool"},
      status: {"default": "active", "enum": ["active", "revoked"], "required": true, "type": "string"},
      granted_by: {"type": "uuid"},
      granted_by_name: {"type": "string"},
      revoked_at: {"type": "timestamp"},
      revoked_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_access_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "membership_id"}], "name": "comm_access_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["account_id"], "onDelete": "cascade", "ref": "comm_accounts", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "status"}], "name": "comm_access_member"},
    ],
    checks: [],
  },
  comm_delegations: {
    // Communication Settings (migration 0500): what the Super Workspace hands one HR Workspace group ("central" or an
    // HR Workspace id). Every switch is off until the Super Workspace turns it on.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      group_id: {"required": true, "type": "string"},
      manage_smtp: {"default": false, "required": true, "type": "bool"},
      manage_imap: {"default": false, "required": true, "type": "bool"},
      connect_own: {"default": false, "required": true, "type": "bool"},
      assign_employees: {"default": false, "required": true, "type": "bool"},
      change_employee_permissions: {"default": false, "required": true, "type": "bool"},
      view_activity: {"default": false, "required": true, "type": "bool"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_delegations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "group_id"}], "name": "comm_delegations_group"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  comm_messages: {
    // Communication Settings (migration 0500): emails of an account, synced from IMAP (folder, uidvalidity, uid) or
    // sent from SampCrew (direction out, email_message_id links the send queue). One row per account, folder and
    // Message-ID, so a sync that runs twice, or a sent email found again in the Sent folder, is never stored twice.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      account_id: {"required": true, "type": "uuid"},
      folder: {"required": true, "type": "string"},
      uidvalidity: {"type": "string"},
      uid: {"type": "int"},
      message_id_header: {"type": "string"},
      thread_key: {"required": true, "type": "string"},
      in_reply_to: {"type": "string"},
      references_list: {"default": {"json": []}, "required": true, "type": "string[]"},
      subject: {"default": "", "required": true, "type": "string"},
      from_addr: {"type": "json"},
      to_addrs: {"default": {"json": []}, "required": true, "type": "json"},
      cc_addrs: {"default": {"json": []}, "required": true, "type": "json"},
      reply_to_addrs: {"default": {"json": []}, "required": true, "type": "json"},
      sent_at: {"required": true, "type": "timestamp"},
      snippet: {"default": "", "required": true, "type": "string"},
      text_body: {"default": "", "required": true, "type": "string"},
      html_body: {"type": "string"},
      seen: {"default": false, "required": true, "type": "bool"},
      flagged: {"default": false, "required": true, "type": "bool"},
      answered: {"default": false, "required": true, "type": "bool"},
      deleted: {"default": false, "required": true, "type": "bool"},
      has_attachments: {"default": false, "required": true, "type": "bool"},
      attachments: {"default": {"json": []}, "required": true, "type": "json"},
      direction: {"default": "in", "enum": ["in", "out"], "required": true, "type": "string"},
      sent_by_membership_id: {"type": "uuid"},
      email_message_id: {"type": "uuid"},
      delivery: {"enum": ["queued", "sent", "failed"], "type": "string"},
      delivery_error: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_messages_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "folder"}, {"col": "message_id_header"}], "name": "comm_messages_once", "where": [{"col": "message_id_header", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["account_id"], "onDelete": "cascade", "ref": "comm_accounts", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "folder"}, {"col": "sent_at", "desc": true}], "name": "comm_messages_list"},
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "thread_key"}], "name": "comm_messages_thread"},
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "folder"}, {"col": "uid"}], "name": "comm_messages_uid"},
    ],
    checks: [],
  },
  comm_drafts: {
    // Communication Settings (migration 0500): a person's unsent email in an account (Compose / Edit Drafts).
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      account_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      mode: {"default": "new", "enum": ["new", "reply", "reply_all", "forward"], "required": true, "type": "string"},
      message_id: {"type": "uuid"},
      to_list: {"default": {"json": []}, "required": true, "type": "string[]"},
      cc_list: {"default": {"json": []}, "required": true, "type": "string[]"},
      bcc_list: {"default": {"json": []}, "required": true, "type": "string[]"},
      subject: {"default": "", "required": true, "type": "string"},
      text_body: {"default": "", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_drafts_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["account_id"], "onDelete": "cascade", "ref": "comm_accounts", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "membership_id"}], "name": "comm_drafts_mine"},
    ],
    checks: [],
  },
  comm_activity: {
    // Communication Settings (migration 0500): the email activity log (sends, receives, syncs, tests, connection and
    // access changes, mailbox opens). groups is a copy of the account's workspaces when it happened, so an HR
    // Workspace sees only its own. Never holds a password, token or email body.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      kind: {"enum": ["smtp", "imap", "access", "config", "mail"], "required": true, "type": "string"},
      event: {"required": true, "type": "string"},
      outcome: {"default": "info", "enum": ["ok", "failed", "info"], "required": true, "type": "string"},
      summary: {"required": true, "type": "string"},
      detail: {"type": "string"},
      account_id: {"type": "uuid"},
      account_email: {"type": "string"},
      connection_id: {"type": "uuid"},
      connection_name: {"type": "string"},
      groups: {"default": {"json": []}, "required": true, "type": "string[]"},
      actor_membership_id: {"type": "uuid"},
      actor_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_activity_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "comm_activity_time"},
      {"cols": [{"col": "tenant_id"}, {"col": "account_id"}, {"col": "created_at", "desc": true}], "name": "comm_activity_account"},
    ],
    checks: [],
  },
  comm_settings: {
    // Sending rules and the activity log email (migration 0630, 10 December 2026): one row per company, Super Workspace
    // only. force_default_sender sends every app email from the company connection (the default SMTP connection).
    // The activity log copies check-ins, check-outs, leave, requests and other audit-trail actions to activity_mail_to
    // through activity_mail_smtp_id (null: the company connection). The cursors say how far the log has read: the
    // audit trail by chain_seq, punches (attendance_events) by received_at plus the ids already sent at that instant.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      force_default_sender: {"default": false, "required": true, "type": "bool"},
      // { category: smtp connection id } per email category (acknowledgements, announcements...); missing: the company connection.
      category_routes: {"default": {"json": {}}, "required": true, "type": "json"},
      activity_mail_enabled: {"default": false, "required": true, "type": "bool"},
      activity_mail_to: {"type": "citext"},
      activity_mail_smtp_id: {"type": "uuid"},
      activity_mail_mode: {"default": "instant", "enum": ["instant", "digest"], "required": true, "type": "string"},
      activity_mail_every_min: {"default": 60, "required": true, "type": "int"},
      activity_mail_categories: {"default": {"json": []}, "required": true, "type": "string[]"},
      activity_cursor_seq: {"type": "int"},
      activity_cursor_punch_at: {"type": "timestamp"},
      activity_cursor_punch_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      activity_last_run_at: {"type": "timestamp"},
      activity_last_sent_at: {"type": "timestamp"},
      activity_last_error: {"type": "string"},
      activity_sent_count: {"default": 0, "required": true, "type": "int"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "comm_settings_tenant"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  comm_oauth_apps: {
    // Communication Settings (migration 0500): the company's own OAuth client (Google or Microsoft) for "Sign in with
    // Google / Microsoft" in the connection wizard. The client secret is in secrets_enc (field key); never shown.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      provider: {"enum": ["google", "microsoft"], "required": true, "type": "string"},
      client_id: {"required": true, "type": "string"},
      directory: {"type": "string"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      secret_hint: {"type": "string"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_oauth_apps_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "provider"}], "name": "comm_oauth_apps_provider"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  comm_oauth_grants: {
    // Communication Settings (migration 0500): a sign-in started with Google or Microsoft. Pending: the state and PKCE
    // verifier while the person is at the provider. Granted: the encrypted refresh token, until the wizard turns it
    // into connections (then deleted) or it expires after an hour.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      provider: {"enum": ["google", "microsoft"], "required": true, "type": "string"},
      state: {"required": true, "type": "string"},
      status: {"default": "pending", "enum": ["pending", "granted"], "required": true, "type": "string"},
      membership_id: {"required": true, "type": "uuid"},
      email: {"type": "citext"},
      display_name: {"type": "string"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      expires_at: {"required": true, "type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comm_oauth_grants_pkey", "primary": true},
      {"cols": [{"col": "state"}], "name": "comm_oauth_grants_state"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  email_connections: {
    // Email connections (1 December 2026): one employee's own work mailbox, connected by the Super Workspace (or an HR
    // Workspace it allowed) so the employee's emails to HR and their reporting manager go out from their own address.
    // The password is in secrets_enc, encrypted with the field key; only secret_hint is ever shown.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      connected_at: {"type": "timestamp"},
      connected_by: {"type": "uuid"},
      connected_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The work email the connection was made for (a changed work email must be connected again).
      email: {"required": true, "type": "citext"},
      employee_id: {"required": true, "type": "uuid"},
      host: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // The last sign-in check: when, whether it worked, the plain-words reason and the server's own answer.
      last_check: {"type": "json"},
      last_sent_at: {"type": "timestamp"},
      port: {"required": true, "type": "int"},
      provider: {"enum": ["microsoft365", "google", "zoho", "yahoo", "godaddy", "hostinger", "custom"], "required": true, "type": "string"},
      secret_hint: {"type": "string"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      security: {"enum": ["starttls", "tls", "none"], "required": true, "type": "string"},
      status: {"default": "failed", "enum": ["connected", "failed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      username: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_connections_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "email_connections_one_per_employee"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  email_messages: {
    access: "tenant", grants: ["insert"],
    columns: {
      attachments: {"default": {"json": []}, "required": true, "type": "json"},
      attempts: {"default": 0, "required": true, "type": "int"},
      // The one invitation to the admin of a new workspace (also shown in the Master Samp Console).
      client_invitation: {"type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Rich-text version (already made safe by the sender); the text body is always sent too.
      html_body: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      next_attempt_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      sent_at: {"type": "timestamp"},
      status: {"default": "queued", "enum": ["queued", "sent", "failed", "skipped", "cancelled", "bounced"], "required": true, "type": "string"},
      subject: {"required": true, "type": "string"},
      template: {"required": true, "type": "string"},
      tenant_id: {"type": "uuid"},
      text_body: {"required": true, "type": "string"},
      // People copied in (30 November 2026: approved-request emails go To one person with others in CC).
      cc_emails: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Replies go to this address (the employee who sent an approved-request email).
      reply_to: {"type": "citext"},
      // The person the email is from (an employee's approved-request email): with a connected work mailbox
      // (email_connections) it goes out from their own address.
      sender_membership_id: {"type": "uuid"},
      // The address it actually went out from, and how: the sender's own mailbox, the company's server or SampCrew's.
      sent_from: {"type": "citext"},
      sent_via: {"enum": ["own_mailbox", "account", "company", "sampcrew", "connection"], "type": "string"},
      to_email: {"required": true, "type": "citext"},
      // Communication Settings (0500): sent from this email account (its SMTP connection), with these headers so the
      // reply lands in the right thread. comm_message_id is the account's copy (comm_messages) updated on delivery.
      comm_account_id: {"type": "uuid"},
      comm_message_id: {"type": "uuid"},
      message_id_header: {"type": "string"},
      in_reply_to: {"type": "string"},
      references_list: {"default": {"json": []}, "required": true, "type": "string[]"},
      bcc_emails: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Sending rules (0630): sent through this SMTP connection only (the activity log email), never another route.
      smtp_connection_id: {"type": "uuid"},
      // Email Studio (0680): the activity (library event), its data, who it is for and about, the rule that sent it,
      // the template used, the sender level and name, a key that stops the same email twice, and opens and clicks
      // where the company switched tracking on.
      studio_event: {"type": "string"},
      studio_category: {"type": "string"},
      studio_vars: {"type": "json"},
      studio_template_id: {"type": "string"},
      resource_type: {"type": "string"},
      resource_id: {"type": "string"},
      link: {"type": "string"},
      recipient_membership_id: {"type": "uuid"},
      subject_membership_id: {"type": "uuid"},
      hr_workspace_id: {"type": "string"},
      rule_id: {"type": "uuid"},
      sender_level: {"enum": ["console", "super", "hr", "employee", "system"], "type": "string"},
      from_name: {"type": "string"},
      dedupe_key: {"type": "string"},
      track_token: {"type": "string"},
      track_links: {"default": {"json": []}, "required": true, "type": "string[]"},
      opened_at: {"type": "timestamp"},
      open_count: {"default": 0, "required": true, "type": "int"},
      clicked_at: {"type": "timestamp"},
      click_count: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_messages_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "next_attempt_at"}], "name": "email_messages_queue", "where": [{"col": "status", "op": "eq", "value": "queued"}]},
      // Ascending on purpose: reports read it backwards, and finds without a sort keep the order the emails were queued in.
      {"cols": [{"col": "tenant_id"}, {"col": "created_at"}], "name": "email_messages_tenant_created"},
      {"cols": [{"col": "track_token"}], "name": "email_messages_track", "where": [{"col": "track_token", "op": "notnull"}]},
      {"cols": [{"col": "dedupe_key"}], "name": "email_messages_dedupe", "where": [{"col": "dedupe_key", "op": "notnull"}]},
    ],
    checks: [
      "CHECK ((jsonb_typeof(attachments) = 'array'::text))",
    ],
  },
  document_requests: {
    // A document asked of a person or an HR Workspace by Super Workspace or an HR Workspace (migration 0100). The
    // file itself is an employee_documents row; this is the requirement, its task, its approval and its history.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      reference: {"required": true, "type": "string"},
      target_type: {"enum": ["employee", "hr_workspace"], "required": true, "type": "string"},
      employee_id: {"type": "uuid"},
      // For employee targets the employee's HR Workspace when asked (null: the central group).
      hr_workspace_id: {"type": "uuid"},
      assignee_membership_id: {"type": "uuid"},
      type_key: {"required": true, "type": "string"},
      doc_category: {"required": true, "type": "string"},
      title: {"required": true, "type": "string"},
      instructions: {"type": "string"},
      reason: {"required": true, "type": "string"},
      due_on: {"type": "date"},
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "required": true, "type": "string"},
      formats: {"default": {"json": ["pdf", "image"]}, "required": true, "type": "string[]"},
      max_mb: {"default": 10, "required": true, "type": "int"},
      expiry_required: {"default": false, "required": true, "type": "bool"},
      replaces_document_id: {"type": "uuid"},
      requested_by_membership_id: {"required": true, "type": "uuid"},
      // The level that asked, and for HR Workspace the HR Workspace (null: company-wide HR). That level verifies it.
      requester_level: {"enum": ["super_workspace", "hr_workspace"], "required": true, "type": "string"},
      requester_hr_workspace_id: {"type": "uuid"},
      status: {"default": "new_request", "enum": ["new_request", "pending_submission", "submitted", "resubmitted", "under_verification", "correction_required", "rejected", "completed", "cancelled"], "required": true, "type": "string"},
      document_id: {"type": "uuid"},
      task_id: {"type": "uuid"},
      approval_request_id: {"type": "uuid"},
      submitted_at: {"type": "timestamp"},
      submitted_by_membership_id: {"type": "uuid"},
      submissions: {"default": 0, "required": true, "type": "int"},
      reviewer_membership_id: {"type": "uuid"},
      reviewer_comment: {"type": "string"},
      decided_at: {"type": "timestamp"},
      completed_at: {"type": "timestamp"},
      cancelled_reason: {"type": "string"},
      reminder_sent_on: {"type": "date"},
      overdue_notified_at: {"type": "timestamp"},
      // Onboarding documents (issue #89, migration 0210): the checklist and library document it came from, whether HR
      // must approve it before onboarding completes, and the extra files of a document that takes several.
      checklist_id: {"type": "uuid"},
      library_item_id: {"type": "uuid"},
      mandatory: {"default": false, "required": true, "type": "bool"},
      max_files: {"default": 1, "required": true, "type": "int"},
      extra_document_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "document_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "document_requests_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "reference"}], "name": "document_requests_reference_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "document_requests_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "hr_workspace_id"}, {"col": "status"}], "name": "document_requests_hr_workspace"},
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "due_on"}], "name": "document_requests_status"},
      {"cols": [{"col": "tenant_id"}, {"col": "requested_by_membership_id"}, {"col": "created_at", "desc": true}], "name": "document_requests_requester"},
      {"cols": [{"col": "tenant_id"}, {"col": "checklist_id"}], "name": "document_requests_checklist"},
    ],
    checks: [
      "CHECK (((length(title) >= 1) AND (length(title) <= 200)))",
    ],
  },
  document_activity: {
    // Every event in a document's life (migration 0100): request, submission, views, downloads, decisions, expiry,
    // access changes. Append only: nobody can change or delete an entry from the app.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      action: {"required": true, "type": "string"},
      document_id: {"type": "uuid"},
      request_id: {"type": "uuid"},
      task_id: {"type": "uuid"},
      approval_request_id: {"type": "uuid"},
      employee_id: {"type": "uuid"},
      hr_workspace_id: {"type": "uuid"},
      actor_membership_id: {"type": "uuid"},
      actor_user_id: {"type": "uuid"},
      // super_workspace, hr_workspace, employee_workspace or system.
      actor_level: {"required": true, "type": "string"},
      actor_hr_workspace_id: {"type": "uuid"},
      comment: {"type": "string"},
      metadata: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "document_activity_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "document_id"}, {"col": "created_at"}], "name": "document_activity_document"},
      {"cols": [{"col": "tenant_id"}, {"col": "request_id"}, {"col": "created_at"}], "name": "document_activity_request"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "document_activity_recent"},
    ],
    checks: [],
  },
  document_access_settings: {
    // Super Workspace's document access switches for one HR Workspace, or for company-wide HR (scope_key central).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      scope_key: {"required": true, "type": "string"},
      hr_workspace_id: {"type": "uuid"},
      switches: {"default": {"json": {}}, "required": true, "type": "json"},
      shared_hr_workspace_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      version: {"default": 1, "required": true, "type": "int"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "document_access_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "scope_key"}], "name": "document_access_settings_scope_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  document_categories: {
    // Custom document categories next to the built-in groups (identity, employment, ...).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      description: {"type": "string"},
      active: {"default": true, "required": true, "type": "bool"},
      created_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "document_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "document_categories_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  document_types: {
    // Custom document types next to the built-in ones (contracts BUILT_IN_DOCUMENT_TYPES).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      category: {"required": true, "type": "string"},
      sensitive: {"default": false, "required": true, "type": "bool"},
      owners: {"default": {"json": ["employee"]}, "required": true, "type": "string[]"},
      active: {"default": true, "required": true, "type": "bool"},
      created_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "document_types_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "document_types_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  employee_compensations: {
    // The salary breakup of a person (Add Employee redesign, 1 December 2026): each component's monthly amount (Basic,
    // HRA, Special, Internet, KRA...), when it starts and the days of the month salary is credited. A change is a new
    // row, so the history is kept. Seen by HR who add employees and by payroll. A salary entered wrongly is corrected
    // in place (3 December 2026), with who corrected it and when; the audit trail keeps the totals before and after.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      currency: {"default": "INR", "required": true, "type": "string"},
      // [{ key, label, kind: earning | variable | benefit | deduction, monthly: "25000.00" }]
      lines: {"default": {"json": []}, "required": true, "type": "json"},
      effective_from: {"required": true, "type": "date"},
      pay_day_from: {"required": true, "type": "int"},
      pay_day_to: {"required": true, "type": "int"},
      note: {"type": "string"},
      // Totals in minor units (paise), for lists and reports.
      gross_monthly_minor: {"required": true, "type": "int"},
      ctc_annual_minor: {"required": true, "type": "int"},
      created_by_membership_id: {"type": "uuid"},
      corrected_at: {"type": "timestamp"},
      corrected_by_membership_id: {"type": "uuid"},
      corrections: {"default": 0, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_compensations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "effective_from", "desc": true}], "name": "employee_compensations_by_employee"},
    ],
    checks: [],
  },
  employee_invitations: {
    // Welcome emails sent to a new employee (1 December 2026): to the work email, the personal email or both, with the
    // sign-in name and the documents asked for. The temporary password is never stored here. Each address keeps its
    // delivery status, copied from email_messages: "sent" only once the mail server accepted it.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      deliver_to: {"enum": ["work", "personal", "both"], "required": true, "type": "string"},
      // [{ kind: work | personal, email, email_message_id, status: sending | sent | not_sent | failed, error, sent_at }]
      emails: {"default": {"json": []}, "required": true, "type": "json"},
      username: {"required": true, "type": "citext"},
      documents: {"default": {"json": []}, "required": true, "type": "string[]"},
      sent_by_membership_id: {"type": "uuid"},
      // The offer letter attached to this welcome email as a PDF (0600, 4 December 2026).
      offer_letter_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_invitations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "employee_invitations_by_employee"},
    ],
    checks: [],
  },
  employee_documents: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      archived_at: {"type": "timestamp"},
      category: {"enum": ["id_proof", "address_proof", "contract", "offer_letter", "policy", "certificate", "tax", "other"], "required": true, "type": "string"},
      content_type: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The person the document belongs to. Empty for an HR Workspace's own documents (owner_type hr_workspace).
      employee_id: {"type": "uuid"},
      file_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      sha256: {"required": true, "type": "string"},
      // Centralized document management (migration 0100). Whose profile the file is in: a person or an HR Workspace.
      owner_type: {"default": "employee", "enum": ["employee", "hr_workspace"], "required": true, "type": "string"},
      // The HR Workspace the owner belonged to when the file was added (or the HR Workspace itself).
      hr_workspace_id: {"type": "uuid"},
      // The document request it answers, and the document type (contracts BUILT_IN_DOCUMENT_TYPES or document_types).
      request_id: {"type": "uuid"},
      type_key: {"type": "string"},
      doc_category: {"type": "string"},
      // DOC-XXXXXXXX, shown to people and searchable.
      reference: {"type": "string"},
      // Versions of one requirement: a resubmission or replacement points at the version before it.
      version: {"default": 1, "required": true, "type": "int"},
      previous_document_id: {"type": "uuid"},
      superseded_at: {"type": "timestamp"},
      expires_on: {"type": "date"},
      expired_at: {"type": "timestamp"},
      submitter_remarks: {"type": "string"},
      size_bytes: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      uploaded_by_membership_id: {"type": "uuid"},
      // HR verification of an employee upload (HR Tasks, profile changes). Null for documents nobody needs to check.
      verification_remarks: {"type": "string"},
      verification_status: {"enum": ["pending", "verified", "rejected", "correction_required"], "type": "string"},
      verified_at: {"type": "timestamp"},
      verified_by_membership_id: {"type": "uuid"},
      visibility: {"default": "employee", "enum": ["employee", "hr_only"], "required": true, "type": "string"},
      // The HR task or profile change the upload belongs to.
      task_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_documents_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "employee_documents_tenant_id_id_key"},
      {"cols": [{"col": "storage_key"}], "name": "employee_documents_storage_key_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "employee_documents_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "hr_workspace_id"}, {"col": "created_at", "desc": true}], "name": "employee_documents_hr_workspace"},
      {"cols": [{"col": "tenant_id"}, {"col": "request_id"}], "name": "employee_documents_request"},
      {"cols": [{"col": "tenant_id"}, {"col": "verification_status"}, {"col": "created_at", "desc": true}], "name": "employee_documents_status"},
      {"cols": [{"col": "tenant_id"}, {"col": "reference"}], "name": "employee_documents_reference"},
    ],
    checks: [
      "CHECK (((length(title) >= 1) AND (length(title) <= 200)))",
      "CHECK ((size_bytes > 0))",
      "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    ],
  },
  employee_drafts: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      data: {"default": {"json": {}}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      step: {"default": 0, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_drafts_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "updated_at", "desc": true}], "name": "employee_drafts_owner"},
    ],
    checks: [
      "CHECK (((step >= 0) AND (step <= 10)))",
      "CHECK ((jsonb_typeof(data) = 'object'::text))",
    ],
  },
  employee_number_series: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      next_value: {"default": 1, "required": true, "type": "int"},
      padding: {"default": 4, "required": true, "type": "int"},
      prefix: {"default": "EMP", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "employee_number_series_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((prefix ~ '^[A-Z0-9-]{0,10}$'::text))",
      "CHECK (((padding >= 1) AND (padding <= 10)))",
      "CHECK ((next_value > 0))",
    ],
  },
  employee_profiles: {
    // The rest of the employee profile (see packages/contracts/src/profile.ts): addresses, emergency contacts,
    // education, previous employment, skills. Employees change it through profile updates that HR approves.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      address: {"type": "json"},
      // Cancelled cheque and other bank documents (ids in employee_documents). Added by 0620.
      bank_documents: {"type": "json"},
      blood_group: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      education: {"type": "json"},
      emergency: {"type": "json"},
      employee_id: {"required": true, "type": "uuid"},
      employment: {"type": "json"},
      // Identity and address proof uploads: {identityDocumentId, addressProofDocumentId}.
      identity_documents: {"type": "json"},
      marital_status: {"type": "string"},
      nationality: {"type": "string"},
      skills: {"type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "employee_profiles_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  employee_record_details: {
    // The employee record's own fields (issue #86, contracts employee-record.ts): family, gate pass, work status,
    // CTC figures and notes. Everything else on the record lives where it already did.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      any_details: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      ctc_annual: {"scale": 2, "type": "decimal"},
      ctc_annual_in_hand: {"scale": 2, "type": "decimal"},
      ctc_monthly_fixed: {"scale": 2, "type": "decimal"},
      employee_id: {"required": true, "type": "uuid"},
      father_name: {"type": "string"},
      gate_pass_id: {"type": "string"},
      mother_name: {"type": "string"},
      // A parent's Aadhaar number, encrypted, and its last four digits for the masked display.
      parent_aadhaar_enc: {"type": "string"},
      parent_aadhaar_last4: {"type": "string"},
      parents_address: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
      work_status: {"enum": ["working", "on_notice", "on_long_leave", "inactive", "left"], "type": "string"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "employee_record_details_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  employee_salaries: {
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      annual_ctc: {"required": true, "scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      currency: {"required": true, "type": "string"},
      effective_from: {"required": true, "type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      employer_pf_monthly: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      esi_enabled: {"default": true, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"type": "string"},
      pf_enabled: {"default": true, "required": true, "type": "bool"},
      pt_enabled: {"default": true, "required": true, "type": "bool"},
      structure_id: {"required": true, "type": "uuid"},
      tds_enabled: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_salaries_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "employee_salaries_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "effective_from"}], "name": "employee_salaries_tenant_id_employee_id_effective_from_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "structure_id"], "onDelete": "no_action", "ref": "salary_structures", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((annual_ctc > (0)::numeric))",
      "CHECK ((currency ~ '^[A-Z]{3}$'::text))",
      "CHECK ((length(note) <= 500))",
    ],
  },
  employee_salary_lines: {
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      component_id: {"required": true, "type": "uuid"},
      monthly: {"required": true, "scale": 2, "type": "decimal"},
      position: {"required": true, "type": "int"},
      salary_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "salary_id"}, {"col": "component_id"}], "name": "employee_salary_lines_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "salary_id"], "onDelete": "cascade", "ref": "employee_salaries", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "component_id"], "onDelete": "no_action", "ref": "pay_components", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((monthly >= (0)::numeric))",
    ],
  },
  employee_sensitive: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      account_holder_name: {"type": "string"},
      account_type: {"type": "string"},
      bank_account_enc: {"type": "string"},
      bank_branch: {"type": "string"},
      bank_name: {"type": "string"},
      bank_routing_enc: {"type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      national_id_enc: {"type": "string"},
      // Another government ID (passport, voter ID, driving licence): its type, and the number encrypted.
      other_id_enc: {"type": "string"},
      other_id_type: {"type": "string"},
      tax_id_enc: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "employee_id"}], "name": "employee_sensitive_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  employee_signatures: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      employee_id: {"required": true, "type": "uuid"},
      options: {"default": {"json": {}}, "required": true, "type": "json"},
      sync_mode: {"enum": ["auto", "manual"], "type": "string"},
      sync_requested_at: {"type": "timestamp"},
      template: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "employee_signatures_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  employee_skills: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      employee_id: {"required": true, "type": "uuid"},
      level: {"required": true, "type": "int"},
      skill_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "skill_id"}], "name": "employee_skills_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id", "skill_id"], "onDelete": "cascade", "ref": "skills", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "skill_id"}], "name": "employee_skills_skill"},
    ],
    checks: [
      "CHECK (((level >= 1) AND (level <= 4)))",
    ],
  },
  employee_tasks: {
    // HR Tasks and Manager Tasks assigned to one employee (see packages/contracts/src/tasks.ts). A document task
    // links the upload (employee_documents) that HR verifies through the approvals engine (document_verification).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      acknowledged_at: {"type": "timestamp"},
      assigned_by_membership_id: {"required": true, "type": "uuid"},
      assignee_membership_id: {"type": "uuid"},
      // learning: made and kept up to date by Learning, one per enrolment (course_assignment_id).
      category: {"enum": ["hr", "manager", "learning"], "required": true, "type": "string"},
      completed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      // For document tasks: {category, formats, maxMb}.
      document_spec: {"type": "json"},
      // The latest upload for a document task, and its approval request.
      document_id: {"type": "uuid"},
      due_on: {"type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      employee_remarks: {"type": "string"},
      // Every change: [{at, by, action, status, remarks}].
      history: {"default": {"json": []}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["general", "document", "acknowledgement", "learning"], "required": true, "type": "string"},
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "required": true, "type": "string"},
      reviewer_remarks: {"type": "string"},
      // When the employee first opened it (clears the "new" count).
      seen_at: {"type": "timestamp"},
      status: {"default": "new", "enum": ["new", "not_started", "in_progress", "pending_review", "completed", "reopened", "cancelled"], "required": true, "type": "string"},
      submitted_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      verification_request_id: {"type": "uuid"},
      // A task made for a document request (migration 0100): the request, and its status shown on the task.
      request_id: {"type": "uuid"},
      request_status: {"type": "string"},
      // A learning task (migration 0360): its enrolment, the learning stage it shows, and where it opens.
      course_assignment_id: {"type": "uuid"},
      learning_stage: {"type": "string"},
      link: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_tasks_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "employee_tasks_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "course_assignment_id"}], "name": "employee_tasks_learning", "where": [{"col": "course_assignment_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "employee_tasks_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "assigned_by_membership_id"}, {"col": "created_at", "desc": true}], "name": "employee_tasks_assigner"},
    ],
    checks: [
      "CHECK (((length(title) >= 1) AND (length(title) <= 200)))",
    ],
  },
  hr_workspaces: {
    // An HR Workspace (Console > Super Workspace > HR Workspace > Employee): a department, branch or region of the
    // company with its own admins and a subset of the company's modules (features). Its people are the employees
    // whose hr_workspace_id points here. Archived ones keep their history; their people go back to the central group.
    access: "tenant", grants: ["insert", "select", "update"], touch: true, triggers: ["workspace_limit_hr"],
    columns: {
      archived_at: {"type": "timestamp"},
      code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      department_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      description: {"default": "", "required": true, "type": "string"},
      // Switched off for Employee Workspace people of this HR Workspace by its admins (within its own features).
      employee_off_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      features: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Employee-data permissions the Super Workspace switched off for this HR Workspace's admins (HR_WORKSPACE_PERMISSION_SWITCHES).
      permissions_off: {"default": {"json": []}, "required": true, "type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "department", "enum": ["department", "branch", "region", "business_unit", "other"], "required": true, "type": "string"},
      location_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      // -1: no limit of its own (the company's employee limit still applies).
      max_employees: {"default": -1, "required": true, "type": "int"},
      name: {"required": true, "type": "string"},
      status: {"default": "active", "enum": ["active", "suspended", "archived"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Goes up on every change, so a change made on an older version is refused instead of overwriting another.
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "hr_workspaces_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "hr_workspaces_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "hr_workspaces_name", "where": [{"col": "archived_at", "op": "null"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "hr_workspaces_code", "where": [{"col": "code", "op": "notnull"}, {"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}], "name": "hr_workspaces_status"},
    ],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 80)))",
      "CHECK ((max_employees >= '-1'::integer))",
    ],
  },
  member_module_assignments: {
    // Modules one employee does NOT get although their HR Workspace (or, in the central group, the company) holds
    // them, chosen by the HR Workspace admins or the Super Workspace. Stored as what is withheld, so a module the HR
    // Workspace gains later reaches its people unless someone takes it away from them. Pages (FEATURE_PARTS keys)
    // unticked under Page access at registration (issue #86) are kept here too.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_level: {"enum": ["super", "hr"], "type": "string"},
      updated_by_membership_id: {"type": "uuid"},
      version: {"default": 1, "required": true, "type": "int"},
      withheld_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Employee Workspace sections (EMPLOYEE_SECTIONS) the Super Workspace gave this person beyond the company's
      // predefined set, and the ones it took away from them (30 November 2026). Only the Super Workspace writes these.
      added_sections: {"default": {"json": []}, "type": "string[]"},
      removed_sections: {"default": {"json": []}, "type": "string[]"},
      sections_version: {"default": 0, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "member_module_assignments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "member_module_assignments_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  level_permissions: {
    // Permissions the Super Workspace sets per level: for one HR Workspace (subject_id its id, or "central" for
    // company-wide HR people) or for every Employee Workspace (subject_id "all"). permissions maps a key from the
    // contracts registry (HR_LEVEL_PERMISSIONS, EMPLOYEE_LEVEL_PERMISSIONS) to on or off; a key not saved has its
    // default. scope_hr_workspace_ids lists the other HR Workspaces view_other_hr reaches (null: all of them).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      permissions: {"default": {"json": {}}, "required": true, "type": "json"},
      scope_hr_workspace_ids: {"type": "string[]"},
      subject_id: {"required": true, "type": "string"},
      // hr_template / employee_template (subject_id "default"): the editable default permission templates (2026-11-23).
      subject_type: {"enum": ["hr_workspace", "employee_workspace", "hr_template", "employee_template"], "required": true, "type": "string"},
      // The template last applied, and who applied it, for Settings > Workspace Permissions.
      template: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "level_permissions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "subject_type"}, {"col": "subject_id"}], "name": "level_permissions_subject"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  employee_transfers: {
    // Every move of an employee between HR Workspaces (or to and from the central group). Attendance, leave and
    // payroll records stay with the person; only who looks after them changes.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      from_hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      reason: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_hr_workspace_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_transfers_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "employee_transfers_employee"},
    ],
    checks: [],
  },
  config_versions: {
    // Change history of the delegation chain: each change to what the company, an HR Workspace or one employee may
    // use, with the level that made it (console, super, hr), the values before and after, and the new version.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      action: {"required": true, "type": "string"},
      actor_label: {"type": "string"},
      actor_membership_id: {"type": "uuid"},
      changes: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      level: {"enum": ["console", "super", "hr", "employee"], "required": true, "type": "string"},
      target_id: {"required": true, "type": "string"},
      target_type: {"enum": ["company", "hr_workspace", "member"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "config_versions_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "target_type"}, {"col": "target_id"}, {"col": "created_at", "desc": true}], "name": "config_versions_target"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "config_versions_recent"},
    ],
    checks: [],
  },
  employees: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["employees_no_manager_cycle", "employees_sync_membership"],
    columns: {
      // The data import that created it, if any.
      source_import_id: {"type": "uuid"},
      // Add Employee redesign (1 December 2026): office phone besides the personal one; a reporting manager typed by
      // name who is not in SampCrew (yet); the HR manager (someone in SampCrew or a name as typed); office, remote or
      // hybrid work; and the last welcome email sent.
      office_phone: {"type": "string"},
      manager_name: {"type": "string"},
      hr_manager_employee_id: {"type": "uuid"},
      hr_manager_name: {"type": "string"},
      work_arrangement: {"enum": ["office", "remote", "hybrid"], "type": "string"},
      // Role tags shown next to the person's name everywhere (1 December 2026): [{ label, kind }], at most three.
      role_tags: {"type": "json"},
      role_tags_updated_at: {"type": "timestamp"},
      role_tags_updated_by: {"type": "uuid"},
      invited_at: {"type": "timestamp"},
      invitation_id: {"type": "uuid"},
      confirmation_date: {"type": "date"},
      // Confirmation after probation (10 December 2026, added by 0620): the month and week reminders sent to HR for a
      // Confirmed on date { for, sent: ['month', 'week'] }, HR's go-ahead { for, decision, by, at }, and the "now
      // permanent: start their paid leave" notice HR has not closed yet { for, done }.
      confirmation_reminders: {"type": "json"},
      confirmation_decision: {"type": "json"},
      permanent_notice: {"type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      current_department_id: {"type": "uuid"},
      current_designation_id: {"type": "uuid"},
      current_grade: {"type": "string"},
      current_legal_entity_id: {"type": "uuid"},
      current_location_id: {"type": "uuid"},
      current_manager_employee_id: {"type": "uuid"},
      date_of_birth: {"type": "date"},
      date_of_joining: {"required": true, "type": "date"},
      default_shift_id: {"type": "uuid"},
      employee_code: {"required": true, "type": "string"},
      employment_type: {"default": "full_time", "enum": ["full_time", "part_time", "contract", "intern", "temporary"], "required": true, "type": "string"},
      erased_at: {"type": "timestamp"},
      exit_reason: {"type": "string"},
      exit_type: {"enum": ["resignation", "termination", "retirement", "contract_end", "other"], "type": "string"},
      first_name: {"required": true, "type": "string"},
      // The HR Workspace that looks after the person (Super > HR > Employee). Null: the company's central group, run by
      // the Super Workspace. Changed only by a transfer, which is kept in employee_transfers.
      hr_workspace_id: {"type": "uuid"},
      gender: {"enum": ["female", "male", "non_binary", "undisclosed"], "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // How the record was added: a new joiner, or someone already working here (past joining date, own code,
      // opening leave balances). Records from before this column have none and are new joiners.
      joined_as: {"enum": ["new_joiner", "existing"], "type": "string"},
      last_name: {"default": "", "required": true, "type": "string"},
      // Legal middle name (issue #86); the legal name is first, middle and last. preferred_name is separate.
      middle_name: {"type": "string"},
      last_working_day: {"type": "date"},
      membership_id: {"type": "uuid"},
      personal_email: {"type": "citext"},
      phone: {"type": "string"},
      photo_content_type: {"enum": ["image/png", "image/jpeg", "image/webp"], "type": "string"},
      photo_key: {"type": "string"},
      photo_updated_at: {"type": "timestamp"},
      preferred_name: {"type": "string"},
      probation_end_date: {"type": "date"},
      resignation_date: {"type": "date"},
      status: {"default": "active", "enum": ["pre_boarding", "probation", "active", "notice", "exited"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      work_email: {"type": "citext"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employees_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "employees_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_code"}], "name": "employees_tenant_id_employee_code_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "employees_tenant_id_membership_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "work_email"}], "name": "employees_work_email", "where": [{"col": "work_email", "op": "notnull"}, {"col": "status", "op": "ne", "value": "exited"}]},
    ],
    fks: [
      {"cols": ["tenant_id", "current_department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "current_location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "current_designation_id"], "onDelete": "no_action", "ref": "designations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "current_manager_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "current_legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "default_shift_id"], "onDelete": "no_action", "ref": "shift_templates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "hr_workspace_id"], "onDelete": "no_action", "ref": "hr_workspaces", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "current_manager_employee_id"}], "name": "employees_manager"},
      {"cols": [{"col": "tenant_id"}, {"col": "current_department_id"}], "name": "employees_department"},
      {"cols": [{"col": "tenant_id"}, {"col": "hr_workspace_id"}], "name": "employees_hr_workspace"},
      {"name": "employees_name", "skip": "col: lower(((first_name || ' '::text) || last_name))"},
    ],
    checks: [
      "CHECK (((length(employee_code) >= 1) AND (length(employee_code) <= 40)))",
      "CHECK (((length(first_name) >= 1) AND (length(first_name) <= 80)))",
      "CHECK ((length(last_name) <= 80))",
      "CHECK (((current_manager_employee_id IS NULL) OR (current_manager_employee_id <> id)))",
      "CHECK (((probation_end_date IS NULL) OR (probation_end_date >= date_of_joining)))",
      "CHECK (((last_working_day IS NULL) OR (last_working_day >= date_of_joining)))",
      "CHECK (((photo_key IS NULL) = (photo_content_type IS NULL)))",
    ],
  },
  employment_records: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      change_reason: {"enum": ["hire", "transfer", "promotion", "manager_change", "correction", "rehire", "other"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      department_id: {"type": "uuid"},
      designation_id: {"type": "uuid"},
      effective_from: {"required": true, "type": "date"},
      effective_to: {"type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      employment_type: {"enum": ["full_time", "part_time", "contract", "intern", "temporary"], "required": true, "type": "string"},
      grade: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"required": true, "type": "uuid"},
      location_id: {"type": "uuid"},
      manager_employee_id: {"type": "uuid"},
      note: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employment_records_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "employment_records_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "designation_id"], "onDelete": "no_action", "ref": "designations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "manager_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "employment_records_tenant_id_employee_id_daterange_excl", "skip": "gist"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "effective_from", "desc": true}], "name": "employment_records_employee"},
    ],
    checks: [
      "CHECK (((effective_to IS NULL) OR (effective_to >= effective_from)))",
    ],
  },
  expense_categories: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      max_per_claim: {"scale": 2, "type": "decimal"},
      name: {"required": true, "type": "string"},
      receipt_required: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "expense_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "expense_categories_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "expense_categories_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 60)))",
      "CHECK ((max_per_claim > (0)::numeric))",
    ],
  },
  expense_claims: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      amount: {"required": true, "scale": 2, "type": "decimal"},
      approval_request_id: {"type": "uuid"},
      category_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"required": true, "type": "string"},
      decided_at: {"type": "timestamp"},
      description: {"required": true, "type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      paid_at: {"type": "timestamp"},
      payroll_run_id: {"type": "uuid"},
      receipt_key: {"type": "string"},
      receipt_name: {"type": "string"},
      receipt_sha256: {"type": "string"},
      receipt_size: {"type": "int"},
      receipt_type: {"type": "string"},
      spent_on: {"required": true, "type": "date"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "cancelled", "paid"], "required": true, "type": "string"},
      submitted_by_membership_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "expense_claims_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "expense_claims_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "category_id"], "onDelete": "no_action", "ref": "expense_categories", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "payroll_run_id"], "onDelete": "no_action", "ref": "payroll_runs", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "status"}], "name": "expense_claims_employee"},
    ],
    checks: [
      "CHECK ((amount > (0)::numeric))",
      "CHECK ((currency ~ '^[A-Z]{3}$'::text))",
      "CHECK (((length(description) >= 3) AND (length(description) <= 500)))",
      "CHECK (((status <> 'paid'::text) OR (payroll_run_id IS NOT NULL)))",
    ],
  },
  features: {
    access: "shared", grants: ["select"],
    columns: {
      key: {"required": true, "type": "string"},
      kind: {"enum": ["boolean", "limit"], "required": true, "type": "string"},
      module: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      unit: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "key"}], "name": "features_pkey", "primary": true},
    ],
    fks: [],
    indexes: [],
    checks: [
      "CHECK ((key ~ '^[a-z][a-z0-9_]*$'::text))",
    ],
  },
  goal_checkins: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      by_membership_id: {"required": true, "type": "uuid"},
      confidence: {"enum": ["on_track", "at_risk", "off_track"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      goal_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"default": "", "required": true, "type": "string"},
      progress: {"required": true, "scale": 1, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
      values: {"default": {"json": []}, "required": true, "type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "goal_checkins_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "goal_id"], "onDelete": "cascade", "ref": "goals", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "goal_id"}, {"col": "created_at", "desc": true}], "name": "goal_checkins_goal"},
    ],
    checks: [
      "CHECK (((progress >= (0)::numeric) AND (progress <= (100)::numeric)))",
      "CHECK ((length(note) <= 1000))",
    ],
  },
  goal_key_results: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      current_value: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      goal_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      position: {"required": true, "type": "int"},
      start_value: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      target_value: {"required": true, "scale": 2, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      unit: {"default": "", "required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "goal_key_results_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "goal_key_results_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "goal_id"], "onDelete": "cascade", "ref": "goals", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "goal_key_results_goal", "skip": "col: \"position\""},
    ],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 200)))",
      "CHECK ((length(unit) <= 20))",
      "CHECK ((target_value <> start_value))",
    ],
  },
  goals: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      confidence: {"enum": ["on_track", "at_risk", "off_track"], "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      description: {"default": "", "required": true, "type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_checkin_at: {"type": "timestamp"},
      parent_goal_id: {"type": "uuid"},
      period_end: {"required": true, "type": "date"},
      period_start: {"required": true, "type": "date"},
      progress: {"default": 0, "required": true, "scale": 1, "type": "decimal"},
      reported_progress: {"default": 0, "required": true, "scale": 1, "type": "decimal"},
      status: {"default": "active", "enum": ["active", "completed", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      weight: {"default": 0, "required": true, "type": "int"},
      // learning: a goal Learning keeps for one enrolment (migration 0360); its progress follows the course.
      source: {"default": "manual", "enum": ["manual", "learning"], "required": true, "type": "string"},
      course_assignment_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "goals_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "goals_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "course_assignment_id"}], "name": "goals_learning", "where": [{"col": "course_assignment_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id", "parent_goal_id"], "onDelete": "no_action", "ref": "goals", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "period_end", "desc": true}], "name": "goals_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "parent_goal_id"}], "name": "goals_parent", "where": [{"col": "parent_goal_id", "op": "notnull"}]},
    ],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 200)))",
      "CHECK ((length(description) <= 2000))",
      "CHECK (((weight >= 0) AND (weight <= 100)))",
      "CHECK (((progress >= (0)::numeric) AND (progress <= (100)::numeric)))",
      "CHECK (((reported_progress >= (0)::numeric) AND (reported_progress <= (100)::numeric)))",
      "CHECK ((period_end >= period_start))",
      "CHECK (((parent_goal_id IS NULL) OR (parent_goal_id <> id)))",
    ],
  },
  help_activity: {
    // Help & Support: one row per person and article: how often they opened it, when last (Recently viewed), their
    // "Was this helpful?" answer and the tutorial steps they finished.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      article_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      done_steps: {"default": {"json": []}, "required": true, "type": "int[]"},
      // "Was this helpful?" No, with what was missing (0680); feedback_reviewed once a Console Admin dealt with it.
      feedback_at: {"type": "timestamp"},
      feedback_comment: {"type": "string"},
      feedback_reviewed: {"default": false, "required": true, "type": "bool"},
      level: {"enum": ["super", "hr", "employee"], "type": "string"},
      helpful: {"type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_viewed_at: {"type": "timestamp"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      views: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_activity_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "article_id"}], "name": "help_activity_one_per_person"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "last_viewed_at", "desc": true}], "name": "help_activity_recent"},
      {"cols": [{"col": "article_id"}], "name": "help_activity_by_article"},
    ],
    checks: [],
  },
  help_articles: {
    // Help & Support articles: FAQs, step-by-step guides, interactive tutorials, troubleshooting, quick starts, feature
    // briefs and articles. Audience "public" is the Help & Support page anyone can read before signing in.
    // Managed in the Console. Built-in articles (builtin_key) come with the catalogue; once a Console Admin edits one
    // (customised_at) or deletes one (deleted_at) the catalogue sync leaves it alone. Each is shown only to its
    // audiences, while its feature is on for the person and they hold its permission.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      // Help & Support v2 (0680): archived (when), author (Console Admin or the Super Workspace member), featured,
      // pinned, priority, internal (Console Admin team only), faqs and notes, publish_at for scheduled articles,
      // published_at, review fields for company articles, target_tenant_ids (only these companies; empty = all),
      // tenant_id (a company's own article, written by its Super Workspace), troubleshooting and version.
      archived_at: {"type": "timestamp"},
      audiences: {"default": {"json": []}, "required": true, "type": "string[]"},
      author_name: {"type": "string"},
      created_by_admin_id: {"type": "uuid"},
      created_by_membership_id: {"type": "uuid"},
      faqs: {"default": {"json": []}, "required": true, "type": "json"},
      featured: {"default": false, "required": true, "type": "bool"},
      internal: {"default": false, "required": true, "type": "bool"},
      notes: {"default": "", "required": true, "type": "string"},
      notify_on_publish: {"default": false, "required": true, "type": "bool"},
      pinned: {"default": false, "required": true, "type": "bool"},
      priority: {"default": "normal", "enum": ["normal", "high", "critical"], "required": true, "type": "string"},
      publish_at: {"type": "timestamp"},
      published_at: {"type": "timestamp"},
      review_note: {"type": "string"},
      reviewed_by_admin_id: {"type": "uuid"},
      source_query_id: {"type": "uuid"},
      submitted_at: {"type": "timestamp"},
      target_tenant_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      tenant_id: {"type": "uuid"},
      troubleshooting: {"type": "json"},
      updated_by_membership_id: {"type": "uuid"},
      version: {"default": 1, "required": true, "type": "int"},
      body: {"default": "", "required": true, "type": "string"},
      builtin_key: {"type": "string"},
      category_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      customised_at: {"type": "timestamp"},
      deleted_at: {"type": "timestamp"},
      feature: {"type": "string"},
      href: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      image_url: {"type": "string"},
      keywords: {"default": {"json": []}, "required": true, "type": "string[]"},
      // The icon of a feature brief or article card (others show their category's).
      icon: {"type": "string"},
      kind: {"enum": ["faq", "guide", "tutorial", "troubleshooting", "quickstart", "feature", "article"], "required": true, "type": "string"},
      permission: {"type": "string"},
      related: {"default": {"json": []}, "required": true, "type": "string[]"},
      slug: {"required": true, "type": "string"},
      sort: {"default": 100, "required": true, "type": "int"},
      status: {"default": "published", "enum": ["published", "draft", "pending_review", "scheduled", "archived"], "required": true, "type": "string"},
      steps: {"default": {"json": []}, "required": true, "type": "json"},
      summary: {"default": "", "required": true, "type": "string"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
      video_url: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_articles_pkey", "primary": true},
      {"cols": [{"col": "slug"}], "name": "help_articles_slug"},
    ],
    fks: [
      {"cols": ["category_id"], "onDelete": "restrict", "ref": "help_categories", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "status"}, {"col": "publish_at"}], "name": "help_articles_scheduled", "where": [{"col": "publish_at", "op": "notnull"}]},
      {"cols": [{"col": "tenant_id"}, {"col": "status"}], "name": "help_articles_by_company", "where": [{"col": "tenant_id", "op": "notnull"}]},
      {"cols": [{"col": "category_id"}, {"col": "sort"}], "name": "help_articles_by_category"},
      {"cols": [{"col": "builtin_key"}], "name": "help_articles_builtin", "where": [{"col": "builtin_key", "op": "notnull"}]},
    ],
    checks: [],
  },
  help_categories: {
    // Help & Support categories and subcategories (parent_id), by module, workspace level or topic. Same built-in
    // and Console rules as help_articles.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      audiences: {"default": {"json": []}, "required": true, "type": "string[]"},
      builtin_key: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      customised_at: {"type": "timestamp"},
      deleted_at: {"type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      feature: {"type": "string"},
      icon: {"default": "book", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      parent_id: {"type": "uuid"},
      sort: {"default": 100, "required": true, "type": "int"},
      status: {"default": "published", "enum": ["published", "draft"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_categories_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "help_categories_key"},
    ],
    fks: [
      {"cols": ["parent_id"], "onDelete": "restrict", "ref": "help_categories", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "sort"}], "name": "help_categories_by_sort"},
    ],
    checks: [],
  },
  help_queries: {
    // Raise a Query: a question someone could not answer from the help centre. It belongs to their company, has a
    // ticket number per company (HQ-00012) and goes to the level above (route): the HR Workspace that looks after an
    // employee (hr_workspace_id; null is the company-wide HR team), the Super Workspace, or the Console Admin team.
    // The raiser's name, level, workspace and contact details are kept as they were when it was raised.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      article_id: {"type": "uuid"},
      assignee_admin_id: {"type": "uuid"},
      assignee_membership_id: {"type": "uuid"},
      category_key: {"required": true, "type": "string"},
      category_label: {"required": true, "type": "string"},
      client_id: {"type": "string"},
      // SampConnect conversation (0680): its id there, the state of the queue that sends it (pending until made,
      // members and messages sent), retries with back-off, and the last error in words.
      connect_attempts: {"default": 0, "required": true, "type": "int"},
      connect_conversation_id: {"type": "string"},
      connect_error: {"type": "string"},
      connect_members: {"default": {"json": []}, "required": true, "type": "string[]"},
      connect_next_at: {"type": "timestamp"},
      connect_state: {"default": "pending", "enum": ["off", "pending", "synced", "failed"], "required": true, "type": "string"},
      converted_article_id: {"type": "uuid"},
      closed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"required": true, "type": "string"},
      feature: {"type": "string"},
      file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      // Seen positions: the raiser's, and the handling team's (shared by the team, as in the support inbox).
      handler_seen_at: {"type": "timestamp"},
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_handler_message_at: {"type": "timestamp"},
      last_message_at: {"type": "timestamp"},
      last_raiser_message_at: {"type": "timestamp"},
      number: {"required": true, "type": "int"},
      page: {"type": "string"},
      // Console triage: low, normal, high or urgent (set by whoever handles it).
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "type": "string"},
      raised_by_membership_id: {"type": "uuid"},
      raiser_email: {"type": "string"},
      raiser_level: {"enum": ["super", "hr", "employee"], "required": true, "type": "string"},
      raiser_name: {"required": true, "type": "string"},
      raiser_phone: {"type": "string"},
      raiser_seen_at: {"type": "timestamp"},
      raiser_workspace: {"type": "string"},
      rating: {"type": "int"},
      rating_comment: {"type": "string"},
      resolved_at: {"type": "timestamp"},
      route: {"enum": ["hr", "super", "console"], "required": true, "type": "string"},
      status: {"default": "open", "enum": ["open", "under_review", "in_progress", "awaiting_user", "resolved", "closed"], "required": true, "type": "string"},
      subject: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"default": "question", "enum": ["question", "problem", "suggestion", "documentation"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_queries_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "number"}], "name": "help_queries_number"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["raised_by_membership_id"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
      {"cols": ["assignee_membership_id"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "connect_state"}, {"col": "connect_next_at"}], "name": "help_queries_connect_queue"},
      {"cols": [{"col": "tenant_id"}, {"col": "raised_by_membership_id"}, {"col": "last_message_at", "desc": true}], "name": "help_queries_mine"},
      {"cols": [{"col": "tenant_id"}, {"col": "route"}, {"col": "status"}, {"col": "last_message_at", "desc": true}], "name": "help_queries_inbox"},
      {"cols": [{"col": "route"}, {"col": "last_message_at", "desc": true}], "name": "help_queries_console"},
      {"cols": [{"col": "client_id"}], "name": "help_queries_by_client_id", "where": [{"col": "client_id", "op": "notnull"}]},
    ],
    checks: [
      "CHECK ((number >= 1))",
    ],
  },
  help_query_categories: {
    // The categories people choose from when they raise a query, managed in the Console. "Other" is built in and
    // cannot be removed. to_console sends a category's queries straight to the Console Admin team.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      builtin_key: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      customised_at: {"type": "timestamp"},
      deleted_at: {"type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      label: {"required": true, "type": "string"},
      sort: {"default": 100, "required": true, "type": "int"},
      to_console: {"default": false, "required": true, "type": "bool"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_query_categories_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "help_query_categories_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  help_query_messages: {
    // The conversation on a query: messages from the raiser and the handlers, handlers' internal notes (kind note,
    // never shown to the raiser) and events (status changes, assignment, escalation). Author identity is kept as it
    // was when written.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      author_admin_id: {"type": "uuid"},
      author_kind: {"enum": ["member", "console", "system"], "required": true, "type": "string"},
      author_level: {"enum": ["console", "super", "hr", "employee"], "type": "string"},
      author_membership_id: {"type": "uuid"},
      author_name: {"type": "string"},
      author_workspace: {"type": "string"},
      body: {"required": true, "type": "string"},
      client_id: {"type": "string"},
      // Sent to the SampConnect conversation (0680): messages written in SampCrew before the conversation existed and
      // status events are passed on once, in order (connect_sent_at). Internal notes never leave SampCrew.
      connect_sent_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "message", "enum": ["message", "note", "event"], "required": true, "type": "string"},
      query_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_query_messages_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["query_id"], "onDelete": "cascade", "ref": "help_queries", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "query_id"}, {"col": "created_at"}], "name": "help_query_messages_by_query"},
    ],
    checks: [],
  },
  help_settings: {
    // Help & Support settings for the whole application (one row, key default), set in the Console.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      attachments: {"default": true, "required": true, "type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      escalation: {"default": true, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      reopen_days: {"default": 14, "required": true, "type": "int"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      welcome: {"default": "", "required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_settings_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "help_settings_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  help_article_revisions: {
    // Version history of help articles (0680): a copy of the article after every change, publish, archive, approval
    // or restore, so any earlier version can be read and restored. Written by the API only.
    access: "shared", grants: ["select"],
    columns: {
      action: {"enum": ["created", "updated", "published", "unpublished", "scheduled", "archived", "restored", "approved", "rejected", "submitted"], "required": true, "type": "string"},
      article_id: {"required": true, "type": "uuid"},
      by_admin_id: {"type": "uuid"},
      by_membership_id: {"type": "uuid"},
      by_name: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"type": "string"},
      snapshot: {"required": true, "type": "json"},
      status: {"required": true, "type": "string"},
      tenant_id: {"type": "uuid"},
      title: {"required": true, "type": "string"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_article_revisions_pkey", "primary": true},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "article_id"}, {"col": "created_at", "desc": true}], "name": "help_article_revisions_by_article"},
    ],
    checks: [],
  },
  help_notices: {
    // Known Issues & Maintenance (0680): notices from the Console Admin team about the application (an issue being
    // fixed, planned maintenance, a fixed bug), with their updates. Shown by audience and company (target_tenant_ids,
    // empty = all) in the help centre, as a banner and on the public page.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      article_slug: {"type": "string"},
      audiences: {"default": {"json": []}, "required": true, "type": "string[]"},
      banner: {"default": true, "required": true, "type": "bool"},
      body: {"default": "", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_admin_id: {"type": "uuid"},
      deleted_at: {"type": "timestamp"},
      ends_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["issue", "maintenance", "resolved", "info"], "required": true, "type": "string"},
      modules: {"default": {"json": []}, "required": true, "type": "string[]"},
      published: {"default": true, "required": true, "type": "bool"},
      severity: {"default": "minor", "enum": ["minor", "major", "critical"], "required": true, "type": "string"},
      starts_at: {"type": "timestamp"},
      state: {"enum": ["investigating", "identified", "monitoring", "scheduled", "in_progress", "resolved", "completed"], "required": true, "type": "string"},
      target_tenant_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updates: {"default": {"json": []}, "required": true, "type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_notices_pkey", "primary": true},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "published"}, {"col": "updated_at", "desc": true}], "name": "help_notices_live"},
    ],
    checks: [],
  },
  help_walkthroughs: {
    // First-use walkthroughs per module (0680): the steps shown the first time someone opens a page. Built-in ones
    // (builtin_key) come with the catalogue; a Console Admin can change (customised_at), switch off or add them.
    // version goes up when the steps change, so people see the new walkthrough once.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      audiences: {"default": {"json": []}, "required": true, "type": "string[]"},
      builtin_key: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      customised_at: {"type": "timestamp"},
      deleted_at: {"type": "timestamp"},
      feature: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      route: {"required": true, "type": "string"},
      steps: {"default": {"json": []}, "required": true, "type": "json"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_walkthroughs_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "help_walkthroughs_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  help_walkthrough_progress: {
    // Who went through (or closed) which walkthrough version (0680), so it shows only the first time.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      membership_id: {"required": true, "type": "uuid"},
      outcome: {"enum": ["completed", "dismissed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_walkthrough_progress_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "key"}], "name": "help_walkthrough_progress_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  help_org_settings: {
    // What each company's Super Workspace may do with its own help content (0680), set by the Console Admin team:
    // off, write for approval, or publish directly; and the levels it may publish to. No row = off.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      levels: {"default": {"json": []}, "required": true, "type": "string[]"},
      publish: {"default": "off", "enum": ["off", "approval", "direct"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_org_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "help_org_settings_tenant"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  help_searches: {
    // Help centre searches (0680), for "most searched topics" and searches that found nothing. The words searched
    // (lower case, trimmed), how many results, and the level; never who searched.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      level: {"enum": ["super", "hr", "employee"], "required": true, "type": "string"},
      results: {"default": 0, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      term: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_searches_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "created_at", "desc": true}], "name": "help_searches_by_date"},
    ],
    checks: [],
  },
  help_article_daily: {
    // Article views per day (0680), so analytics can be filtered by date. One row per company, article, day and level.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      article_id: {"required": true, "type": "uuid"},
      day: {"required": true, "type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      level: {"enum": ["super", "hr", "employee"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      views: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_article_daily_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "article_id"}, {"col": "day"}, {"col": "level"}], "name": "help_article_daily_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "day"}], "name": "help_article_daily_by_day"},
    ],
    checks: [],
  },
  help_media: {
    // Pictures uploaded for help articles (0680): screenshots and covers. The file is in storage (storage_key); it is
    // served at /help-media/<id> to anyone with the link, like the article pictures it belongs to.
    access: "shared", grants: ["select"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      size: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"type": "uuid"},
      type: {"required": true, "type": "string"},
      uploaded_by_admin_id: {"type": "uuid"},
      uploaded_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "help_media_pkey", "primary": true},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },

  helpdesk_articles: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      body: {"required": true, "type": "string"},
      category_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      published: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "helpdesk_articles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "helpdesk_articles_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "category_id"], "onDelete": "no_action", "ref": "helpdesk_categories", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "updated_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 200)))",
      "CHECK (((length(body) >= 10) AND (length(body) <= 20000)))",
    ],
  },
  helpdesk_cases: {
    access: "tenant", grants: ["insert", "select", "update"], touch: true, triggers: ["helpdesk_cases_guard"],
    columns: {
      assignee_membership_id: {"type": "uuid"},
      // Other handlers working the case with the assignee (the lead). They see it in "Assigned to me" and get its replies.
      collaborator_membership_ids: {"default": {"json": []}, "type": "uuid[]"},
      category_id: {"required": true, "type": "uuid"},
      closed_at: {"type": "timestamp"},
      confidential: {"required": true, "type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"required": true, "type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      first_responded_at: {"type": "timestamp"},
      first_response_due_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      number: {"required": true, "type": "int"},
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "required": true, "type": "string"},
      raised_by_membership_id: {"required": true, "type": "uuid"},
      reopened_count: {"default": 0, "required": true, "type": "int"},
      requester_membership_id: {"type": "uuid"},
      resolution_due_at: {"type": "timestamp"},
      resolved_at: {"type": "timestamp"},
      satisfaction: {"type": "int"},
      satisfaction_comment: {"type": "string"},
      status: {"default": "open", "enum": ["open", "in_progress", "waiting_on_employee", "resolved", "closed"], "required": true, "type": "string"},
      subject: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "helpdesk_cases_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "helpdesk_cases_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "number"}], "name": "helpdesk_cases_tenant_id_number_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "requester_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "raised_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "category_id"], "onDelete": "no_action", "ref": "helpdesk_categories", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "assignee_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at", "desc": true}], "name": "helpdesk_cases_queue"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "helpdesk_cases_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "assignee_membership_id"}], "name": "helpdesk_cases_assignee", "whereRaw": "(status <> ALL (ARRAY['resolved'::text, 'closed'::text]))"},
    ],
    checks: [
      "CHECK (((length(subject) >= 3) AND (length(subject) <= 200)))",
      "CHECK (((length(description) >= 10) AND (length(description) <= 5000)))",
      "CHECK (((satisfaction >= 1) AND (satisfaction <= 5)))",
      "CHECK ((length(satisfaction_comment) <= 1000))",
    ],
  },
  helpdesk_categories: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      confidential: {"default": false, "required": true, "type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      first_response_hours: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      resolution_hours: {"type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "helpdesk_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "helpdesk_categories_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "helpdesk_categories_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 80)))",
      "CHECK ((length(description) <= 500))",
      "CHECK (((first_response_hours >= 1) AND (first_response_hours <= 2160)))",
      "CHECK (((resolution_hours >= 1) AND (resolution_hours <= 2160)))",
      "CHECK (((first_response_hours IS NULL) OR (resolution_hours IS NULL) OR (resolution_hours >= first_response_hours)))",
    ],
  },
  helpdesk_category_handlers: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      category_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      position: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "category_id"}, {"col": "membership_id"}], "name": "helpdesk_category_handlers_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "category_id"], "onDelete": "cascade", "ref": "helpdesk_categories", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  helpdesk_counters: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      last_number: {"default": 0, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "helpdesk_counters_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  helpdesk_events: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      action: {"enum": ["created", "status", "assigned", "collaborator_added", "collaborator_removed", "priority", "category", "rated"], "required": true, "type": "string"},
      by_membership_id: {"type": "uuid"},
      case_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      from_value: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      to_value: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "helpdesk_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "case_id"], "onDelete": "cascade", "ref": "helpdesk_cases", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "case_id"}, {"col": "created_at"}], "name": "helpdesk_events_case"},
    ],
    checks: [],
  },
  helpdesk_messages: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      ai_interaction_id: {"type": "uuid"},
      author_membership_id: {"required": true, "type": "uuid"},
      body: {"required": true, "type": "string"},
      case_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      internal: {"default": false, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "helpdesk_messages_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "case_id"], "onDelete": "cascade", "ref": "helpdesk_cases", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "author_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "ai_interaction_id"], "onDelete": "no_action", "ref": "ai_interactions", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "case_id"}, {"col": "created_at"}], "name": "helpdesk_messages_case"},
    ],
    checks: [
      "CHECK (((length(body) >= 1) AND (length(body) <= 5000)))",
    ],
  },
  holiday_calendars: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_default: {"default": false, "required": true, "type": "bool"},
      legal_entity_id: {"type": "uuid"},
      location_id: {"type": "uuid"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      weekly_offs: {"default": {"json": [0, 6]}, "required": true, "type": "int[]"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "holiday_calendars_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "holiday_calendars_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}], "name": "holiday_calendars_one_default", "where": [{"col": "is_default", "op": "true"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
      "CHECK ((weekly_offs <@ ARRAY[(0)::smallint, (1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint]))",
    ],
  },
  holidays: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      calendar_id: {"required": true, "type": "uuid"},
      holiday_date: {"required": true, "type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_optional: {"default": false, "required": true, "type": "bool"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "holidays_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "calendar_id"}, {"col": "holiday_date"}], "name": "holidays_tenant_id_calendar_id_holiday_date_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "calendar_id"], "onDelete": "cascade", "ref": "holiday_calendars", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
    ],
  },
  idempotency_keys: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      actor_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      key: {"required": true, "type": "string"},
      request_hash: {"required": true, "type": "string"},
      response_body: {"type": "json"},
      response_status: {"type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "actor_id"}, {"col": "key"}], "name": "idempotency_keys_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(key) >= 8) AND (length(key) <= 128)))",
    ],
  },
  field_keys: {
    // The field encryption key ring (one document, key "ring"): the current key first, then older keys kept only
    // until every value is re-encrypted. Kept here so the server needs nothing but the database connection; see
    // packages/db/src/field-keys.ts. Not encrypted: it is the key that opens the *_enc columns, so a copy of the
    // database (or of a backup, which BACKUP_PASSPHRASE locks) can open them.
    access: "platform", grants: [],
    columns: {
      key: {"enum": ["ring"], "required": true, "type": "string"},
      keys: {"required": true, "type": "json"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "key"}], "name": "field_keys_pkey", "primary": true},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  import_job_rows: {
    // One spreadsheet row of a data import: its cells as uploaded, what validation found and what the import did.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      cells: {"default": {"json": []}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decision: {"enum": ["skip", "update", "create"], "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      issues: {"default": {"json": []}, "required": true, "type": "json"},
      job_id: {"required": true, "type": "uuid"},
      // The existing record it matches: {recordId, label, by}.
      match: {"type": "json"},
      record_id: {"type": "uuid"},
      record_label: {"type": "string"},
      row: {"required": true, "type": "int"},
      status: {"default": "pending", "enum": ["pending", "valid", "warning", "error", "duplicate", "imported", "updated", "skipped", "failed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "import_job_rows_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "import_job_rows_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "job_id"}, {"col": "row"}], "name": "import_job_rows_row"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "job_id"], "onDelete": "cascade", "ref": "import_jobs", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "import_job_rows_status", "cols": [{"col": "tenant_id"}, {"col": "job_id"}, {"col": "status"}]},
    ],
    checks: [],
  },
  import_jobs: {
    // A data import (packages/contracts/src/data-import.ts): the file as read, the column mapping, the options, the
    // counts and who ran it. Kept as the import history; its rows are in import_job_rows.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      ignored_columns: {"default": {"json": []}, "type": "int[]"},
      // Columns of the template the file lacks ([{key, label, required, group}]) and the template's format and sample
      // rows it still had (row numbers), left out by themselves (3 December 2026).
      missing_columns: {"default": {"json": []}, "type": "json"},
      template_rows_skipped: {"default": {"json": []}, "type": "int[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_label: {"type": "string"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      // Custom fields made from columns of this file: [{key, label, column}].
      created_fields: {"default": {"json": []}, "required": true, "type": "json"},
      error: {"type": "string"},
      file_name: {"required": true, "type": "string"},
      file_sha256: {"required": true, "type": "string"},
      file_size: {"required": true, "type": "int"},
      finished_at: {"type": "timestamp"},
      headers: {"default": {"json": []}, "required": true, "type": "json"},
      // Updated while rows are imported; an import whose heartbeat stopped can carry on.
      heartbeat_at: {"type": "timestamp"},
      // The HR Workspaces of the person who ran it when they work only for those (history is shown to them).
      hr_workspace_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      mapping: {"default": {"json": []}, "required": true, "type": "json"},
      number: {"required": true, "type": "int"},
      options: {"default": {"json": {}}, "required": true, "type": "json"},
      progress_done: {"default": 0, "required": true, "type": "int"},
      row_count: {"default": 0, "required": true, "type": "int"},
      sample: {"default": {"json": []}, "required": true, "type": "json"},
      started_at: {"type": "timestamp"},
      status: {"default": "mapping", "enum": ["mapping", "validated", "importing", "completed", "completed_with_errors", "failed", "cancelled", "interrupted"], "required": true, "type": "string"},
      summary: {"default": {"json": {}}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"enum": ["employees", "candidates", "clients", "contacts", "departments", "job_titles", "master_values"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      validated_at: {"type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "import_jobs_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "import_jobs_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "number"}], "name": "import_jobs_number"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"name": "import_jobs_created", "cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}]},
    ],
    checks: [
      "CHECK (((length(file_name) >= 1) AND (length(file_name) <= 255)))",
    ],
  },
  instance_secrets: {
    // This installation's own signing keys (sign-in tokens for the Web Portal, mobile app and Console), created
    // randomly by the API on its first start and kept here, encrypted with the field encryption key (field_keys), instead of in
    // the server's environment. See apps/api/src/platform/config/instance-secrets.ts.
    access: "platform", grants: [],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // "generated" (by the API) or "environment" (moved from an older release's JWT_* variable).
      origin: {"enum": ["generated", "environment"], "required": true, "type": "string"},
      // setup_code: the one-time code for creating the first Super admin; deleted once that is done.
      key: {"enum": ["jwt_access", "jwt_platform", "setup_code"], "required": true, "type": "string"},
      value_enc: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "key"}], "name": "instance_secrets_pkey", "primary": true},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  integration_connections: {
    // A company's own connection to an outside service (API & Integrations, Super Workspace). Secret values are one
    // encrypted JSON object in credentials_enc (never returned); settings holds the non-secret values.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      credentials_enc: {"required": true, "type": "string"},
      disconnected_at: {"type": "timestamp"},
      display: {"default": {"json": {}}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Incoming webhooks and SampConnect: the SHA-256 of the key the other system sends, and its last characters.
      inbound_key_hash: {"type": "string"},
      inbound_key_hint: {"type": "string"},
      last_test: {"type": "json"},
      last_used_at: {"type": "timestamp"},
      name: {"required": true, "type": "string"},
      provider: {"required": true, "type": "string"},
      // Last characters of each saved secret, by field.
      secret_hints: {"default": {"json": {}}, "required": true, "type": "json"},
      settings: {"default": {"json": {}}, "type": "json"},
      // Who inside the company may use it: { hr: off|use|full, hrWorkspaceIds: [...]|null, employee: off|use }.
      share: {"default": {"json": {"hr": "off", "hrWorkspaceIds": null, "employee": "off"}}, "required": true, "type": "json"},
      status: {"default": "active", "enum": ["active", "error", "disconnected", "paused"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
      verified_at: {"type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "integration_connections_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "integration_connections_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "provider"}], "name": "integration_connections_provider"},
    ],
    checks: [
      "CHECK (((length(provider) >= 2) AND (length(provider) <= 64)))",
      "CHECK (((length(name) >= 3) AND (length(name) <= 80)))",
      "CHECK ((length(status_reason) <= 500))",
    ],
  },
  integration_logs: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      action: {"required": true, "type": "string"},
      // The access level of the person who used it (super, hr, employee), or system for SampCrew itself.
      actor_level: {"type": "string"},
      connection_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"type": "string"},
      duration_ms: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"type": "uuid"},
      ok: {"required": true, "type": "bool"},
      // Counted against the company's monthly API call limit (calls, messages, events).
      metered: {"default": false, "required": true, "type": "bool"},
      status_code: {"type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "integration_logs_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "connection_id"], "onDelete": "cascade", "ref": "integration_connections", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "connection_id"}, {"col": "created_at", "desc": true}], "name": "integration_logs_connection"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "integration_logs_tenant_time"},
    ],
    checks: [
      "CHECK ((length(action) <= 60))",
      "CHECK ((length(detail) <= 1000))",
    ],
  },
  // Console: the master integration catalogue. One row per provider the Console switched (offered or hidden), and
  // every provider the Console defined itself (custom, with its definition). Companies read it; never change it.
  integration_catalogue: {
    access: "shared", grants: ["select"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      custom: {"default": false, "required": true, "type": "bool"},
      definition: {"type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      state: {"default": "offered", "enum": ["offered", "hidden"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "integration_catalogue_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "integration_catalogue_key"},
    ],
    fks: [
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: ["CHECK (((length(key) >= 2) AND (length(key) <= 64)))"],
  },
  // Console: which integrations each plan includes, which are paid add-ons, and its limits (-1: no limit).
  integration_plan_rules: {
    access: "shared", grants: ["select"],
    columns: {
      addon_providers: {"default": {"json": []}, "required": true, "type": "string[]"},
      categories: {"default": {"json": []}, "required": true, "type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      max_connections: {"default": -1, "required": true, "type": "int"},
      mode: {"default": "all", "enum": ["all", "selected"], "required": true, "type": "string"},
      monthly_calls: {"default": -1, "required": true, "type": "int"},
      plan_key: {"required": true, "type": "string"},
      providers: {"default": {"json": []}, "required": true, "type": "string[]"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "integration_plan_rules_pkey", "primary": true},
      {"cols": [{"col": "plan_key"}], "name": "integration_plan_rules_plan"},
    ],
    fks: [
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  // Console, per company: add-ons granted, providers or categories blocked, actions restricted, limits changed.
  integration_company_access: {
    access: "tenant", grants: ["select"],
    columns: {
      blocked: {"default": {"json": []}, "required": true, "type": "string[]"},
      blocked_categories: {"default": {"json": []}, "required": true, "type": "string[]"},
      granted: {"default": {"json": []}, "required": true, "type": "string[]"},
      max_connections: {"type": "int"},
      monthly_calls: {"type": "int"},
      note: {"default": "", "required": true, "type": "string"},
      restricted: {"default": {"json": {}}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "integration_company_access_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: ["CHECK ((length(note) <= 500))"],
  },
  interview_feedback: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      interview_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      ratings: {"required": true, "type": "json"},
      recommendation: {"enum": ["strong_no", "no", "yes", "strong_yes"], "required": true, "type": "string"},
      submitted_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      summary: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "interview_feedback_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "interview_feedback_tenant_id_id_key"},
      {"cols": [{"col": "interview_id"}, {"col": "membership_id"}], "name": "interview_feedback_interview_id_membership_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "interview_id", "membership_id"], "onDelete": "cascade", "ref": "interview_panelists", "refCols": ["tenant_id", "interview_id", "membership_id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((length(summary) <= 5000))",
    ],
  },
  interview_panelists: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      interview_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "interview_id"}, {"col": "membership_id"}], "name": "interview_panelists_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "interview_id"}, {"col": "membership_id"}], "name": "interview_panelists_tenant_id_interview_id_membership_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "interview_id"], "onDelete": "cascade", "ref": "interviews", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "interview_panelists_member"},
    ],
    checks: [],
  },
  interviews: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      application_id: {"required": true, "type": "uuid"},
      cancel_reason: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      duration_minutes: {"required": true, "type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      location_text: {"type": "string"},
      meeting_url: {"type": "string"},
      mode: {"enum": ["in_person", "video", "phone"], "required": true, "type": "string"},
      starts_at: {"required": true, "type": "timestamp"},
      status: {"default": "scheduled", "enum": ["scheduled", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "interviews_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "interviews_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "application_id"], "onDelete": "cascade", "ref": "applications", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "application_id"}], "name": "interviews_application"},
    ],
    checks: [
      "CHECK (((length(title) >= 2) AND (length(title) <= 120)))",
      "CHECK (((duration_minutes >= 10) AND (duration_minutes <= 480)))",
      "CHECK ((length(meeting_url) <= 500))",
      "CHECK ((length(location_text) <= 200))",
      "CHECK ((length(cancel_reason) <= 500))",
    ],
  },
  invitations: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      accepted_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email: {"required": true, "type": "citext"},
      expires_at: {"required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      invited_by: {"type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      revoked_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      token_hash: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "invitations_pkey", "primary": true},
      {"cols": [{"col": "token_hash"}], "name": "invitations_token_hash_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  invoice_lines: {
    access: "tenant", grants: ["select"],
    columns: {
      amount: {"required": true, "scale": 2, "type": "decimal"},
      description: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      invoice_id: {"required": true, "type": "uuid"},
      kind: {"enum": ["plan", "addon", "overage", "credit", "discount", "manual"], "type": "string"},
      quantity: {"required": true, "scale": 4, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
      unit_amount: {"required": true, "scale": 4, "type": "decimal"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "invoice_lines_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["invoice_id"], "onDelete": "cascade", "ref": "invoices", "refCols": ["id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  invoices: {
    access: "tenant", grants: ["select"],
    columns: {
      // The workspace's billing details when the invoice was issued (legal name, GSTIN, address).
      buyer: {"type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"required": true, "type": "string"},
      due_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      issued_at: {"type": "timestamp"},
      kind: {"enum": ["subscription", "renewal", "upgrade", "addon", "overage", "manual"], "type": "string"},
      last_reminder_at: {"type": "timestamp"},
      note: {"type": "string"},
      number: {"required": true, "type": "string"},
      paid_at: {"type": "timestamp"},
      paid_reference: {"type": "string"},
      payment_order_id: {"type": "uuid"},
      period_end: {"required": true, "type": "date"},
      period_start: {"required": true, "type": "date"},
      place_of_supply: {"type": "string"},
      provider: {"enum": ["manual", "stripe", "razorpay"], "type": "string"},
      provider_ref: {"type": "string"},
      reminders_sent: {"default": 0, "type": "int"},
      // SAMPLEDGE's details when the invoice was issued.
      seller: {"type": "json"},
      tax_lines: {"default": {"json": []}, "type": "json"},
      void_reason: {"type": "string"},
      status: {"enum": ["draft", "open", "paid", "void", "uncollectible"], "required": true, "type": "string"},
      subtotal: {"required": true, "scale": 2, "type": "decimal"},
      tax: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
      total: {"required": true, "scale": 2, "type": "decimal"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "invoices_pkey", "primary": true},
      {"cols": [{"col": "number"}], "name": "invoices_number_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "invoices_tenant"},
    ],
    checks: [
      "CHECK ((total = (subtotal + tax)))",
    ],
  },
  iq_conversations: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "iq_conversations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "iq_conversations_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "updated_at", "desc": true}], "name": "iq_conversations_member"},
    ],
    checks: [
      "CHECK (((length(title) >= 1) AND (length(title) <= 120)))",
    ],
  },
  iq_messages: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      answer: {"required": true, "type": "json"},
      conversation_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      intent: {"required": true, "type": "string"},
      match: {"required": true, "type": "json"},
      membership_id: {"required": true, "type": "uuid"},
      question: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "iq_messages_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "conversation_id"], "onDelete": "cascade", "ref": "iq_conversations", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "conversation_id"}, {"col": "created_at"}], "name": "iq_messages_conversation"},
    ],
    checks: [
      "CHECK (((length(question) >= 1) AND (length(question) <= 500)))",
    ],
  },
  job_postings: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      location_text: {"default": "", "required": true, "type": "string"},
      public_title: {"required": true, "type": "string"},
      published_at: {"type": "timestamp"},
      requisition_id: {"required": true, "type": "uuid"},
      show_salary: {"default": false, "required": true, "type": "bool"},
      slug: {"required": true, "type": "string"},
      summary: {"default": "", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      unpublished_at: {"type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "job_postings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "job_postings_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "requisition_id"}], "name": "job_postings_tenant_id_requisition_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "slug"}], "name": "job_postings_tenant_id_slug_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "requisition_id"], "onDelete": "cascade", "ref": "job_requisitions", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(public_title) >= 2) AND (length(public_title) <= 120)))",
      "CHECK (((slug ~ '^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$'::text) AND ((length(slug) >= 3) AND (length(slug) <= 40))))",
      "CHECK ((length(summary) <= 400))",
      "CHECK (((length(description) >= 20) AND (length(description) <= 20000)))",
      "CHECK ((length(location_text) <= 120))",
    ],
  },
  job_requisitions: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      approval_request_id: {"type": "uuid"},
      approved_at: {"type": "timestamp"},
      closed_at: {"type": "timestamp"},
      code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      currency: {"required": true, "type": "string"},
      department_id: {"required": true, "type": "uuid"},
      description: {"default": "", "required": true, "type": "string"},
      designation_id: {"type": "uuid"},
      employment_type: {"enum": ["full_time", "part_time", "contract", "intern", "temporary"], "required": true, "type": "string"},
      headcount: {"default": 1, "required": true, "type": "int"},
      hired_count: {"default": 0, "required": true, "type": "int"},
      hiring_manager_membership_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      justification: {"default": "", "required": true, "type": "string"},
      legal_entity_id: {"required": true, "type": "uuid"},
      location_id: {"type": "uuid"},
      opened_at: {"type": "timestamp"},
      reason: {"default": "new_role", "enum": ["new_role", "replacement"], "required": true, "type": "string"},
      replacing_employee_id: {"type": "uuid"},
      salary_max: {"scale": 2, "type": "decimal"},
      salary_min: {"scale": 2, "type": "decimal"},
      scorecard: {"default": {"json": ["Role skills", "Problem solving", "Communication", "Team fit"]}, "required": true, "type": "string[]"},
      source_scenario_id: {"type": "uuid"},
      status: {"default": "draft", "enum": ["draft", "pending_approval", "approved", "open", "on_hold", "filled", "closed", "cancelled", "rejected"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      target_start_date: {"type": "date"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      work_mode: {"default": "onsite", "enum": ["onsite", "hybrid", "remote"], "required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "job_requisitions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "job_requisitions_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "job_requisitions_tenant_id_code_key"},
    ],
    fks: [
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "designation_id"], "onDelete": "no_action", "ref": "designations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "hiring_manager_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "replacing_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["source_scenario_id"], "onDelete": "set_null", "ref": "workforce_scenarios", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}], "name": "job_requisitions_status"},
      {"cols": [{"col": "tenant_id"}, {"col": "source_scenario_id"}], "name": "job_requisitions_source_scenario", "where": [{"col": "source_scenario_id", "op": "notnull"}]},
    ],
    checks: [
      "CHECK ((salary_min >= (0)::numeric))",
      "CHECK (((length(title) >= 2) AND (length(title) <= 120)))",
      "CHECK (((headcount >= 1) AND (headcount <= 500)))",
      "CHECK ((hired_count >= 0))",
      "CHECK ((salary_max >= (0)::numeric))",
      "CHECK ((length(justification) <= 2000))",
      "CHECK ((length(description) <= 20000))",
      "CHECK (((cardinality(scorecard) >= 1) AND (cardinality(scorecard) <= 12)))",
      "CHECK ((length(status_reason) <= 500))",
      "CHECK (((salary_min IS NULL) OR (salary_max IS NULL) OR (salary_min <= salary_max)))",
      "CHECK (((reason <> 'replacement'::text) OR (replacing_employee_id IS NOT NULL)))",
    ],
  },
  learning_path_courses: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      course_id: {"required": true, "type": "uuid"},
      path_id: {"required": true, "type": "uuid"},
      position: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "path_id"}, {"col": "course_id"}], "name": "learning_path_courses_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "path_id"], "onDelete": "cascade", "ref": "learning_paths", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "course_id"], "onDelete": "no_action", "ref": "courses", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  learning_audiences: {
    // Who a learning module was assigned to: the audience as chosen, the due date and whether new matches keep being enrolled.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      assigned_by_membership_id: {"type": "uuid"},
      audience: {"required": true, "type": "json"},
      course_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      due_on: {"type": "date"},
      enrolled: {"default": 0, "required": true, "type": "int"},
      // The assigner's reach when assigning: 'super', or the HR Workspace scope keys ('central' or HR Workspace ids).
      scope: {"default": {"json": []}, "required": true, "type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      keep_enrolling: {"default": false, "required": true, "type": "bool"},
      // Migration 0361: the assignment options copied to everyone it enrols (start date, mandatory, priority...).
      options: {"default": {"json": {}}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_audiences_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_audiences_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "course_id"], "onDelete": "no_action", "ref": "courses", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "course_id"}], "name": "learning_audiences_course"},
    ],
    checks: [],
  },
  learning_categories: {
    // Categories a workspace added to the predefined list.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_categories_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "learning_categories_name"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 60)))",
    ],
  },
  learning_files: {
    // Videos, audio, documents, presentations and images in the learning library, and files learners attach to assignments.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // For an assignment submission: the learner it belongs to.
      employee_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      // branding: the certificate logo and signature (Learning settings).
      purpose: {"default": "content", "enum": ["content", "submission", "branding"], "required": true, "type": "string"},
      sha256: {"required": true, "type": "string"},
      size: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      uploaded_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_files_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_files_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 200)))",
    ],
  },
  learning_settings: {
    // Learning settings for the company (Super Workspace): defaults for new courses, upload limits, the optional AI
    // helpers, reminders and who hears about completions. One row; missing means the defaults (learning-studio.ts).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      settings: {"default": {"json": {}}, "type": "json"},
      certificate: {"default": {"json": {}}, "required": true, "type": "json"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "learning_settings_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  learning_certificates: {
    // A certificate issued when someone passes a course: what it said when it was issued (so it never changes), and
    // the code anyone can use to check it on the public verification page. Revoked certificates stay, marked.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      certificate_no: {"required": true, "type": "string"},
      verify_code: {"required": true, "type": "string"},
      course_assignment_id: {"required": true, "type": "uuid"},
      course_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      employee_name: {"required": true, "type": "string"},
      course_title: {"required": true, "type": "string"},
      category: {"default": "", "required": true, "type": "string"},
      company_name: {"required": true, "type": "string"},
      completed_on: {"required": true, "type": "date"},
      score_percent: {"type": "decimal", "scale": 1},
      // Migration 0361: the marks behind the score (e.g. 45 of 50) and the course subject, as issued.
      marks_earned: {"type": "decimal", "scale": 2},
      marks_total: {"type": "decimal", "scale": 2},
      subject: {"default": "", "required": true, "type": "string"},
      version: {"type": "int"},
      issued_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      revoked_at: {"type": "timestamp"},
      revoked_reason: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_certificates_pkey", "primary": true},
      {"cols": [{"col": "verify_code"}], "name": "learning_certificates_code"},
      {"cols": [{"col": "tenant_id"}, {"col": "course_assignment_id"}], "name": "learning_certificates_enrolment"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "issued_at", "desc": true}], "name": "learning_certificates_employee"},
    ],
    checks: [],
  },
  learning_hr_permissions: {
    // What the Super Workspace lets each HR Workspace do in Learning (hr_workspace_id null: company-wide HR admins).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      caps: {"default": {"json": []}, "required": true, "type": "string[]"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_hr_permissions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_hr_permissions_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "hr_workspace_id", "nullEqual": true}], "name": "learning_hr_permissions_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  learning_module_versions: {
    // A published version of a learning module, frozen: what learners enrolled on it see and are marked against.
    access: "tenant", grants: ["insert", "select"], touch: false,
    columns: {
      blocks: {"required": true, "type": "json"},
      course_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      duration_minutes: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"default": "", "required": true, "type": "string"},
      published_by_membership_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_module_versions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_module_versions_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "course_id"}, {"col": "version"}], "name": "learning_module_versions_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "course_id"], "onDelete": "no_action", "ref": "courses", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  learning_quiz_attempts: {
    // One try at a quiz: the answers, the marks (by question) and, for short and long answers, the reviewer's marks.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      answers: {"default": {"json": {}}, "required": true, "type": "json"},
      assignment_id: {"required": true, "type": "uuid"},
      attempt_no: {"required": true, "type": "int"},
      block_id: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      deadline_at: {"type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      feedback: {"type": "string"},
      graded_at: {"type": "timestamp"},
      graded_by_membership_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      manual_marks: {"default": {"json": {}}, "required": true, "type": "json"},
      // Migration 0361: the reviewer's remark on each question, shown to the learner with the result.
      remarks: {"default": {"json": {}}, "required": true, "type": "json"},
      passed: {"type": "bool"},
      percent: {"type": "decimal", "scale": 1},
      result: {"type": "json"},
      seed: {"required": true, "type": "string"},
      // Quizzes set to publish results by hand: the result is held (the learner sees "submitted") until HR releases it.
      result_held: {"default": false, "required": true, "type": "bool"},
      released_at: {"type": "timestamp"},
      // Marks the SampCrew AI suggested for written answers ({questionId: {marks, reason}}), for the reviewer.
      ai_suggestions: {"type": "json"},
      status: {"default": "in_progress", "enum": ["in_progress", "submitted", "pending_review", "graded"], "required": true, "type": "string"},
      submitted_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_quiz_attempts_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_quiz_attempts_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "assignment_id"}, {"col": "block_id"}, {"col": "attempt_no"}], "name": "learning_quiz_attempts_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "assignment_id"], "onDelete": "no_action", "ref": "course_assignments", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}], "name": "learning_quiz_attempts_status"},
    ],
    checks: [],
  },
  learning_submissions: {
    // An assignment submission and its review. A resubmission is a new row; earlier ones stay as history.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      assignment_id: {"required": true, "type": "uuid"},
      block_id: {"required": true, "type": "string"},
      course_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      feedback: {"type": "string"},
      file_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      link: {"type": "string"},
      passed: {"type": "bool"},
      reviewed_at: {"type": "timestamp"},
      reviewed_by_membership_id: {"type": "uuid"},
      score: {"type": "decimal", "scale": 1},
      status: {"default": "submitted", "enum": ["submitted", "approved", "rejected", "resubmit"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      text: {"default": "", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_submissions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_submissions_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "assignment_id"], "onDelete": "no_action", "ref": "course_assignments", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at"}], "name": "learning_submissions_queue"},
      {"cols": [{"col": "tenant_id"}, {"col": "assignment_id"}], "name": "learning_submissions_assignment"},
    ],
    checks: [
      "CHECK ((length(text) <= 20000))",
    ],
  },
  learning_paths: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "learning_paths_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "learning_paths_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "title", "fold": "lower"}], "name": "learning_paths_title", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 160)))",
      "CHECK ((length(description) <= 2000))",
    ],
  },
  leave_allocations: {
    // Who gets a leave type, kept apart from the type itself. target employees: the people the criteria reach (within
    // the type's eligibility), given by the Super Workspace or by an HR Workspace for its own people. target
    // hr_workspace: the Super Workspace makes the type available to an HR Workspace (or, hr_workspace_id null, to the
    // company's HR team), which may then allocate it and reviews its applications. Revoked ones are kept for history.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      by_level: {"enum": ["super", "hr", "system"], "required": true, "type": "string"},
      by_membership_id: {"type": "uuid"},
      by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // contracts leaveAllocationCriteria (target employees only).
      criteria: {"default": {"json": {}}, "required": true, "type": "json"},
      // Days a year for these people instead of the type's entitlement.
      entitlement_days: {"scale": 2, "type": "decimal"},
      // target employees: limited to this HR Workspace's people (an HR Workspace's own allocation, or the Super
      // Workspace allocating to an HR Workspace's people). target hr_workspace: the HR Workspace it is made available to.
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      note: {"default": "", "required": true, "type": "string"},
      revoked_at: {"type": "timestamp"},
      revoked_by_membership_id: {"type": "uuid"},
      revoked_by_name: {"type": "string"},
      revoked_reason: {"type": "string"},
      target: {"enum": ["employees", "hr_workspace"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_allocations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "leave_type_id"}, {"col": "hr_workspace_id", "nullEqual": true}], "name": "leave_allocations_one_hr_workspace", "where": [{"col": "target", "op": "eq", "value": "hr_workspace"}, {"col": "revoked_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "leave_type_id"], "onDelete": "no_action", "ref": "leave_types", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "hr_workspace_id"], "onDelete": "no_action", "ref": "hr_workspaces", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "leave_type_id"}, {"col": "target"}], "name": "leave_allocations_type"},
    ],
    checks: [
      "CHECK ((length(note) <= 300))",
    ],
  },
  leave_type_versions: {
    // Every saved state of a leave type (created, edited, deactivated, activated), with who did it, from which level and
    // what changed. Requests keep the version number they were made under.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      action: {"enum": ["created", "updated", "deactivated", "activated"], "required": true, "type": "string"},
      by_level: {"enum": ["super", "hr", "system"], "required": true, "type": "string"},
      by_membership_id: {"type": "uuid"},
      by_name: {"type": "string"},
      // { field: { from, to } } for an update.
      changes: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      note: {"type": "string"},
      // The whole type as saved (name, code, eligibility, policy, approval ...).
      snapshot: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_type_versions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "leave_type_id"}, {"col": "version"}, {"col": "action"}], "name": "leave_type_versions_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "leave_type_id"], "onDelete": "cascade", "ref": "leave_types", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "leave_type_versions_recent"},
    ],
    checks: [],
  },
  leave_ledger: {
    access: "tenant", grants: ["insert", "select"], triggers: ["reject_mutation"],
    columns: {
      accrual_key: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      effective_on: {"required": true, "type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["accrual", "carry_forward", "lapse", "adjustment", "taken", "reversal"], "required": true, "type": "string"},
      leave_request_id: {"type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      leave_year: {"required": true, "type": "int"},
      note: {"type": "string"},
      quantity: {"required": true, "scale": 2, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_ledger_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "leave_type_id"}, {"col": "accrual_key"}], "name": "leave_ledger_accrual_once", "where": [{"col": "accrual_key", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "leave_type_id"], "onDelete": "no_action", "ref": "leave_types", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "leave_request_id"], "onDelete": "no_action", "ref": "leave_requests", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "leave_type_id"}, {"col": "leave_year"}], "name": "leave_ledger_balance"},
    ],
    checks: [
      "CHECK (((leave_year >= 2000) AND (leave_year <= 2200)))",
      "CHECK ((quantity <> (0)::numeric))",
    ],
  },
  leave_policies: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      // 'granted': a balance only adjustments add to (comp-off).
      accrual_method: {"enum": ["annual_upfront", "monthly", "granted", "none"], "required": true, "type": "string"},
      active: {"default": true, "required": true, "type": "bool"},
      allow_negative_balance: {"default": false, "required": true, "type": "bool"},
      annual_entitlement: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      available_during_probation: {"default": true, "required": true, "type": "bool"},
      carry_forward_max: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Scope: each one set narrows who the policy is for; the most specific policy that fits a person wins.
      department_id: {"type": "uuid"},
      designation_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      legal_entity_id: {"type": "uuid"},
      location_id: {"type": "uuid"},
      max_consecutive_days: {"scale": 2, "type": "decimal"},
      min_notice_days: {"default": 0, "required": true, "type": "int"},
      rounding: {"default": "half_day", "enum": ["none", "half_day"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "leave_policies_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "leave_type_id"}, {"col": "legal_entity_id", "nullEqual": true}, {"col": "department_id", "nullEqual": true}, {"col": "designation_id", "nullEqual": true}, {"col": "location_id", "nullEqual": true}], "name": "leave_policies_one_active", "where": [{"col": "active", "op": "true"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "leave_type_id"], "onDelete": "no_action", "ref": "leave_types", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "designation_id"], "onDelete": "no_action", "ref": "designations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((annual_entitlement >= (0)::numeric) AND (annual_entitlement <= (365)::numeric)))",
      "CHECK ((carry_forward_max >= (0)::numeric))",
      "CHECK (((min_notice_days >= 0) AND (min_notice_days <= 365)))",
      "CHECK ((max_consecutive_days > (0)::numeric))",
    ],
  },
  late_reminders: {
    // One reminder to an employee about arriving late on a work day: sent automatically from attendance, or by a
    // manager or HR. The month's live reminders decide the late-coming penalty (attendance_penalties).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      emailed: {"default": false, "required": true, "type": "bool"},
      employee_id: {"required": true, "type": "uuid"},
      first_in: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      late_minutes: {"default": 0, "required": true, "type": "int"},
      month: {"required": true, "type": "string"},
      note: {"type": "string"},
      // Its number in the month when it was sent (1, 2, 3 ...).
      sequence: {"required": true, "type": "int"},
      sent_by_membership_id: {"type": "uuid"},
      source: {"enum": ["auto", "manual"], "required": true, "type": "string"},
      status: {"default": "sent", "enum": ["sent", "withdrawn"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      withdrawn_at: {"type": "timestamp"},
      withdrawn_by_membership_id: {"type": "uuid"},
      withdrawn_reason: {"type": "string"},
      work_date: {"required": true, "type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "late_reminders_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "late_reminders_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "late_reminders_one_live", "where": [{"col": "status", "op": "eq", "value": "sent"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "month"}, {"col": "employee_id"}], "name": "late_reminders_month"},
    ],
    checks: [
      "CHECK ((length(note) <= 500))",
      "CHECK ((length(withdrawn_reason) <= 500))",
    ],
  },
  leave_requests: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      // The employee's local date when the request was made (for same-day leave).
      applied_on: {"type": "date"},
      // Simultaneous or one after the other, when both authorities review it.
      approval_order: {"enum": ["simultaneous", "sequential"], "type": "string"},
      approval_request_id: {"type": "uuid"},
      // Who reviews it: an HR Workspace, the Super Workspace or both. Null on requests made before the rebuild.
      approval_route: {"enum": ["hr", "super", "both"], "type": "string"},
      cancel_reason: {"type": "string"},
      cancelled_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      days: {"required": true, "scale": 2, "type": "decimal"},
      decided_at: {"type": "timestamp"},
      // Supporting documents (comm_files ids).
      document_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      employee_id: {"required": true, "type": "uuid"},
      end_date: {"required": true, "type": "date"},
      end_half: {"default": "full", "enum": ["full", "first_half"], "required": true, "type": "string"},
      // The employee's HR Workspace when they applied (null: the central group), for the HR Workspace dashboards.
      hr_workspace_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      // Each change made while it was pending: the earlier dates, type and reason, who changed it and when.
      modifications: {"default": {"json": []}, "required": true, "type": "json"},
      // The leave type's version and the rules the request was checked and routed by, kept as they were then.
      policy_snapshot: {"type": "json"},
      policy_version: {"type": "int"},
      reason: {"type": "string"},
      // A change to approved leave is a new request; approving it cancels the one it replaces.
      replaces_request_id: {"type": "uuid"},
      // The request (Requests section) this leave was applied with: its approvers decide it, through the request.
      staff_request_id: {"type": "uuid"},
      // Hourly leave: the hours away on that one day (days is the share of a working day).
      start_time: {"type": "string"},
      end_time: {"type": "string"},
      hours: {"scale": 2, "type": "decimal"},
      // The leave application form as it was sent: employee code, name, designation, manager, HR, contact, handover.
      application_form: {"type": "json"},
      requested_by_membership_id: {"type": "uuid"},
      // The HR Workspace that reviews it when HR is on the route (null with reviewer_hr_company: the company's HR team).
      reviewer_hr_company: {"type": "bool"},
      reviewer_hr_workspace_id: {"type": "uuid"},
      // Applied on the day it starts, or after (see discipline_policies); true or absent.
      same_day: {"type": "bool"},
      // Counts as unpaid leave in attendance and payroll (3 December 2026): applied for while the type is not given
      // during probation, or with no quantity assigned. The days do not come off the type's balance.
      unpaid: {"type": "bool"},
      // lop: a day of the common unpaid leave (loss of pay) type, applied for without any quota (29 December 2026).
      unpaid_reason: {"enum": ["probation", "not_assigned", "lop"], "type": "string"},
      start_date: {"required": true, "type": "date"},
      start_half: {"default": "full", "enum": ["full", "second_half"], "required": true, "type": "string"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "leave_requests_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "leave_type_id"], "onDelete": "no_action", "ref": "leave_types", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "leave_requests_tenant_id_employee_id_daterange_excl", "skip": "gist"},
      {"cols": [{"col": "tenant_id"}, {"col": "leave_type_id"}, {"col": "status"}], "name": "leave_requests_type"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "start_date", "desc": true}], "name": "leave_requests_employee"},
    ],
    checks: [
      "CHECK ((days > (0)::numeric))",
      "CHECK ((length(reason) <= 1000))",
      "CHECK ((end_date >= start_date))",
      "CHECK (((start_date < end_date) OR ((start_half = 'full'::text) OR (end_half = 'full'::text))))",
    ],
  },
  leave_types: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      allow_half_day: {"default": true, "required": true, "type": "bool"},
      archived_at: {"type": "timestamp"},
      code: {"required": true, "type": "string"},
      color: {"default": "#4f46e5", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Its approval rules (contracts leaveApprovalRules): routes HR / Super / both, who chooses, order, escalation.
      approval: {"default": {"json": {}}, "required": true, "type": "json"},
      category: {"default": "general", "enum": ["general", "medical", "family", "statutory", "special", "unpaid", "other"], "required": true, "type": "string"},
      // Every calendar day counts, weekly offs and holidays included (maternity leave, for example).
      counts_calendar_days: {"default": false, "required": true, "type": "bool"},
      // Who created it: the person, their name then, and the level they acted from (always the Super Workspace now).
      created_by_level: {"enum": ["super", "hr", "system"], "type": "string"},
      created_by_membership_id: {"type": "uuid"},
      created_by_name: {"type": "string"},
      // Why it was deactivated (archived_at is when).
      deactivated_reason: {"type": "string"},
      description: {"type": "string"},
      // Read from the employee's recorded gender; someone with none recorded is not blocked.
      eligible_gender: {"default": "any", "enum": ["any", "female", "male"], "required": true, "type": "string"},
      // Who it may ever be given to (contracts leaveEligibility); empty lists do not limit.
      eligibility: {"default": {"json": {}}, "required": true, "type": "json"},
      // Applications may start on or after this date.
      effective_from: {"type": "date"},
      // Whether the Super Workspace may make it available to HR Workspaces to allocate.
      hr_allocatable: {"default": true, "required": true, "type": "bool"},
      // Days credited to everyone who can use it on the 1st of each month (issue #83); null: none (manual only).
      monthly_credit: {"type": "string"},
      // The first month (YYYY-MM) credited: the month the credit was switched on. Earlier months are never credited.
      monthly_credit_from: {"type": "string"},
      // Credit every month, quarter or year (3 December 2026): credit_days each period, from the period credit_from
      // (2026-12, 2026-Q4 or 2026) on. Replaces monthly_credit, which is kept in step for monthly credits.
      credit_frequency: {"enum": ["monthly", "quarterly", "yearly"], "type": "string"},
      credit_days: {"type": "string"},
      credit_from: {"type": "string"},
      // A type an HR Workspace creates waits for the Super Workspace (3 December 2026): pending, approved or held.
      // Absent on older types, which count as approved.
      approval_state: {"enum": ["approved", "pending", "held"], "type": "string"},
      approval_comment: {"type": "string"},
      approval_decided_by_name: {"type": "string"},
      approval_decided_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // standard: time off; wfh: counts as present; comp_off: credited by HR; optional_holiday: only on optional holidays.
      kind: {"default": "standard", "enum": ["standard", "wfh", "comp_off", "optional_holiday"], "required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      paid: {"default": true, "required": true, "type": "bool"},
      // Its policy (contracts leaveTypePolicy): entitlement, accrual, durations, notice, carry forward, documents.
      policy: {"default": {"json": {}}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_level: {"enum": ["super", "hr", "system"], "type": "string"},
      updated_by_membership_id: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      // Goes up on every change; each version is kept in leave_type_versions and requests record the one they used.
      version: {"default": 1, "required": true, "type": "int"},
      // Where it appears (2026-11-23): HR Workspace only, Employee Workspace only, or both. No allocation step.
      visibility: {"default": "both", "enum": ["hr", "employee", "both"], "required": true, "type": "string"},
      // Who owns it: the Super Workspace, or an HR Workspace (owner_hr_workspace_id; null for the company HR team).
      owner_level: {"default": "super", "enum": ["super", "hr"], "required": true, "type": "string"},
      owner_hr_workspace_id: {"type": "uuid"},
      // A leave type the application keeps itself (29 December 2026): 'lop' is the common unpaid leave (loss of pay)
      // template, applied for without any quota. Nobody edits or deletes it; the HR manager (HR Workspace) or
      // SAMPLEDGE Console switches it on for the whole company (lop_enabled_all) or for HR Workspaces' people.
      system_key: {"enum": ["lop"], "type": "string"},
      lop_enabled_all: {"type": "bool"},
      lop_hr_workspace_ids: {"type": "json"},
      lop_changed_by_name: {"type": "string"},
      lop_changed_by_level: {"enum": ["hr", "console"], "type": "string"},
      lop_changed_at: {"type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_types_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "leave_types_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "leave_types_tenant_id_code_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((code ~ '^[A-Z0-9_]{1,12}$'::text))",
      "CHECK (((length(name) >= 1) AND (length(name) <= 80)))",
      "CHECK ((color ~ '^#[0-9a-fA-F]{6}$'::text))",
    ],
  },
  legal_entities: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      address: {"type": "string"},
      archived_at: {"type": "timestamp"},
      country_code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"required": true, "type": "string"},
      fiscal_year_start_month: {"default": 4, "required": true, "type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_name: {"type": "string"},
      name: {"required": true, "type": "string"},
      registration_number: {"type": "string"},
      tax_id: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      timezone: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "legal_entities_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "legal_entities_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name"}], "name": "legal_entities_tenant_id_name_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((country_code ~ '^[A-Z]{2}$'::text))",
      "CHECK ((currency ~ '^[A-Z]{3}$'::text))",
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
      "CHECK (((fiscal_year_start_month >= 1) AND (fiscal_year_start_month <= 12)))",
    ],
  },
  lifecycle_events: {
    access: "tenant", grants: ["insert", "select"], triggers: ["reject_mutation"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      details: {"default": {"json": {}}, "required": true, "type": "json"},
      effective_on: {"required": true, "type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["hired", "confirmed", "probation_extended", "transferred", "promoted", "manager_changed", "resigned", "exit_scheduled", "exit_withdrawn", "exited", "rehired", "linked_login"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "lifecycle_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "effective_on", "desc": true}, {"col": "created_at", "desc": true}], "name": "lifecycle_events_employee"},
    ],
    checks: [],
  },
  locations: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      address_line: {"type": "string"},
      archived_at: {"type": "timestamp"},
      city: {"type": "string"},
      code: {"type": "string"},
      country_code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Off: the location keeps its geofence but is not an office for office / home classification (2026-11-25).
      geofence_active: {"default": true, "required": true, "type": "bool"},
      geofence_radius_m: {"type": "int"},
      // The office's own network addresses (IPv4 / IPv6, or CIDR ranges) for the attendance office network check
      // (29 December 2026). A live punch from one of them is an office sign naming this office. Added by 0710.
      network_ips: {"default": {"json": []}, "required": true, "type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"default": "office", "enum": ["office", "branch", "factory", "warehouse", "store", "hospital", "site", "remote_hub"], "required": true, "type": "string"},
      latitude: {"scale": 6, "type": "decimal"},
      legal_entity_id: {"required": true, "type": "uuid"},
      longitude: {"scale": 6, "type": "decimal"},
      name: {"required": true, "type": "string"},
      postal_code: {"type": "string"},
      region: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      timezone: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "locations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "locations_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name"}], "name": "locations_tenant_id_name_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code", "fold": "lower"}], "name": "locations_code", "where": [{"col": "code", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
      "CHECK ((country_code ~ '^[A-Z]{2}$'::text))",
      "CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))",
      "CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))",
      "CHECK (((geofence_radius_m >= 25) AND (geofence_radius_m <= 5000)))",
      "CHECK (((latitude IS NULL) = (longitude IS NULL)))",
      "CHECK (((geofence_radius_m IS NULL) OR (latitude IS NOT NULL)))",
    ],
  },
  master_values: {
    // Master data lists kept as values (packages/contracts/src/master-data.ts): industries, job roles, skills,
    // education, candidate sources and seniority levels. Seeded from the library on first use; never deleted while a
    // record may hold the value: disabled instead (disabled_at).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      category: {"type": "string"},
      code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      disabled_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Stable: records store the key, so renaming a value keeps every record that holds it.
      key: {"required": true, "type": "string"},
      label: {"required": true, "type": "string"},
      level: {"type": "int"},
      list: {"enum": ["industry", "job_role", "education", "candidate_source", "seniority_level"], "required": true, "type": "string"},
      origin: {"default": "custom", "enum": ["library", "custom"], "required": true, "type": "string"},
      position: {"default": 0, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "master_values_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "master_values_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "list"}, {"col": "key"}], "name": "master_values_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "list"}, {"col": "label", "fold": "lower"}], "name": "master_values_label"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"name": "master_values_list", "cols": [{"col": "tenant_id"}, {"col": "list"}, {"col": "position"}]},
    ],
    checks: [
      "CHECK (((length(label) >= 1) AND (length(label) <= 120)))",
    ],
  },
  member_feature_access: {
    access: "tenant", grants: ["select"],
    columns: {
      blocked_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "member_feature_access_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["id"]},
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "membership_id"}], "name": "member_feature_access_membership"},
    ],
    checks: [],
  },
  member_preferences: {
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      appearance: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      dashboard: {"default": {"json": {}}, "required": true, "type": "json"},
      favourites: {"default": {"json": []}, "required": true, "type": "string[]"},
      membership_id: {"required": true, "type": "uuid"},
      notes: {"default": "", "required": true, "type": "string"},
      // My Workforce / My Day, Home cards and sections switched off, the first-login tour and the setup prompt
      // (contracts ExperienceState, issue #86).
      experience: {"type": "json"},
      // Notification channels per category and sound settings (contracts notificationPreferencesInput).
      notifications: {"type": "json"},
      // Attendance notices the person switched on or off (contracts ATTENDANCE_NOTICES); a key not saved has its default.
      attendance_notices: {"type": "json"},
      recents: {"default": {"json": []}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "member_preferences_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((jsonb_typeof(appearance) = 'object'::text))",
      "CHECK ((cardinality(favourites) <= 12))",
      "CHECK (((jsonb_typeof(recents) = 'array'::text) AND (jsonb_array_length(recents) <= 8)))",
      "CHECK ((jsonb_typeof(dashboard) = 'object'::text))",
      "CHECK ((length(notes) <= 4000))",
    ],
  },
  member_presence: {
    // When each member last had SampCrew open (28 November 2026, online status in the chat). The live stream stamps it
    // when it opens and on every heartbeat; a stamp older than about a minute means offline. One row per member.
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      seen_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "member_presence_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "member_presence_member_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  memberships: {
    access: "tenant_or_user", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["memberships_no_manager_cycle", "workspace_limit_employee"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      department_id: {"type": "uuid"},
      employee_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      invited_by: {"type": "uuid"},
      joined_at: {"type": "timestamp"},
      legal_entity_id: {"type": "uuid"},
      location_id: {"type": "uuid"},
      manager_membership_id: {"type": "uuid"},
      provisioned_by: {"enum": ["scim", "sso"], "type": "string"},
      scim_external_id: {"type": "string"},
      status: {"default": "active", "enum": ["invited", "active", "suspended"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      user_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "memberships_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "memberships_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "user_id"}], "name": "memberships_tenant_id_user_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "scim_external_id"}], "name": "memberships_scim_external", "where": [{"col": "scim_external_id", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["user_id"], "onDelete": "cascade", "ref": "users", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "manager_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "user_id"}], "name": "memberships_user"},
      {"cols": [{"col": "tenant_id"}, {"col": "manager_membership_id"}], "name": "memberships_manager"},
      {"cols": [{"col": "tenant_id"}, {"col": "department_id"}], "name": "memberships_department"},
    ],
    checks: [
      "CHECK (((manager_membership_id IS NULL) OR (manager_membership_id <> id)))",
      "CHECK ((length(scim_external_id) <= 300))",
    ],
  },
  mobile_app_config_versions: {
    // Every mobile app configuration the Super Workspace published (Settings > Mobile app), kept for the history and
    // to restore one. Insert-only: a restore publishes a new version copied from an old one.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      changes: {"default": {"json": []}, "required": true, "type": "json"},
      config: {"required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"default": "", "required": true, "type": "string"},
      published_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      published_by: {"type": "uuid"},
      published_by_name: {"default": "", "required": true, "type": "string"},
      restored_from: {"type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "mobile_app_config_versions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "mobile_app_config_versions_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "version"}], "name": "mobile_app_config_versions_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((length(note) <= 300))",
    ],
  },
  mobile_app_configs: {
    // The company's mobile app configuration: the draft being edited and the published one phones follow (with its
    // version). One per workspace. Only hides modules and features on phones; never grants access.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      draft: {"type": "json"},
      draft_revision: {"default": 0, "required": true, "type": "int"},
      draft_updated_at: {"type": "timestamp"},
      draft_updated_by: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"default": "workspace", "required": true, "type": "string"},
      published: {"type": "json"},
      published_at: {"type": "timestamp"},
      published_by: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "mobile_app_configs_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "mobile_app_configs_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "mobile_app_configs_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  mobile_devices: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      app_version: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      installation_id: {"required": true, "type": "string"},
      last_seen_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      last_sync_at: {"type": "timestamp"},
      membership_id: {"required": true, "type": "uuid"},
      model: {"default": "", "required": true, "type": "string"},
      os_version: {"default": "", "required": true, "type": "string"},
      platform: {"enum": ["ios", "android", "web"], "required": true, "type": "string"},
      push_token: {"type": "string"},
      push_token_updated_at: {"type": "timestamp"},
      registered_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      revoked_at: {"type": "timestamp"},
      session_family_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "mobile_devices_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "mobile_devices_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "installation_id"}], "name": "mobile_devices_tenant_id_membership_id_installation_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "mobile_devices_push", "where": [{"col": "push_token", "op": "notnull"}, {"col": "revoked_at", "op": "null"}]},
    ],
    checks: [
      "CHECK (((length(installation_id) >= 16) AND (length(installation_id) <= 80)))",
      "CHECK ((length(app_version) <= 20))",
      "CHECK ((length(model) <= 80))",
      "CHECK ((length(os_version) <= 40))",
      "CHECK ((length(push_token) <= 250))",
    ],
  },
  mobile_module_usage: {
    // Who used which mobile app module on which day (one row per person, module and day), so the Super Workspace is
    // warned before hiding a module people use. Kept 90 days.
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      day: {"required": true, "type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      module: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "mobile_module_usage_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "module"}, {"col": "day"}, {"col": "membership_id"}], "name": "mobile_module_usage_once"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "day"}], "name": "mobile_module_usage_day"},
    ],
    checks: [],
  },
  live_events: {
    // Short-lived events pushed to open browsers over /notifications/stream (new notices, chat messages, read
    // receipts). Written in the transaction that caused them, so only committed changes are pushed; every API server
    // watches this collection and forwards events to its own connected members. Rows older than an hour are deleted.
    // `console` events go to the Console Admins connected to /platform/support/stream instead (support chat).
    access: "tenant", grants: ["insert", "select", "delete"],
    columns: {
      console: {"type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      data: {"default": {"json": {}}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_ids: {"required": true, "type": "uuid[]"},
      // Null for Console-wide events (Console notifications that belong to no workspace).
      tenant_id: {"type": "uuid"},
      type: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "live_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "created_at"}], "name": "live_events_created"},
    ],
    checks: [],
  },
  notification_policies: {
    // The organisation's notification rules set by the Super Workspace (contracts notificationPolicyInput): categories
    // everyone sees, required emails, whether sound, desktop and phone push are allowed, and starting choices. One per workspace.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      policy: {"default": {"json": {}}, "required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "notification_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "notification_policies_one_per_workspace"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  tenant_mail_settings: {
    // Settings > Email setup (issue #83): the company's own SMTP server, used for every email SampCrew sends for it
    // while enabled. The password is in secrets_enc, encrypted with the field key; only secret_hint is ever shown.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      enabled: {"default": false, "required": true, "type": "bool"},
      from_address: {"required": true, "type": "citext"},
      from_name: {"default": "", "required": true, "type": "string"},
      host: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // The last Test connection: when, whether it worked and what the server said.
      last_test: {"type": "json"},
      port: {"required": true, "type": "int"},
      reply_to: {"default": "", "required": true, "type": "string"},
      secret_hint: {"type": "string"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      security: {"enum": ["starttls", "tls", "none"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      username: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "tenant_mail_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "tenant_mail_settings_one_per_workspace"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  notifications: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      body: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      link: {"type": "string"},
      membership_id: {"required": true, "type": "uuid"},
      read_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      // Shared notification model (contracts/notifications.ts). Absent on notices raised before it (read as derived values).
      category: {"type": "string"},
      priority: {"enum": ["low", "normal", "high", "urgent"], "type": "string"},
      // How many events this notice stands for: repeated events with the same dedupe_key fold into one unread notice.
      count: {"type": "int"},
      dedupe_key: {"type": "string"},
      resource_type: {"type": "string"},
      resource_id: {"type": "string"},
      actor_membership_id: {"type": "uuid"},
      updated_at: {"type": "timestamp"},
      // The notice asks the person to act (contracts kindNeedsAction or Notice.action); migration 0170 fills older rows.
      action_required: {"type": "bool"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "notifications_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "dedupe_key"}], "name": "notifications_one_unread_per_key", "where": [{"col": "dedupe_key", "op": "notnull"}, {"col": "read_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "created_at", "desc": true}], "name": "notifications_inbox"},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "category"}, {"col": "created_at", "desc": true}], "name": "notifications_by_category"},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "read_at"}, {"col": "updated_at", "desc": true}], "name": "notifications_unread"},
    ],
    checks: [
      "CHECK (((link IS NULL) OR (link ~ '^/'::text)))",
    ],
  },
  offers: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      above_range: {"default": false, "required": true, "type": "bool"},
      application_id: {"required": true, "type": "uuid"},
      approval_request_id: {"type": "uuid"},
      base_salary: {"required": true, "scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      currency: {"required": true, "type": "string"},
      designation_id: {"type": "uuid"},
      expires_on: {"required": true, "type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      job_title: {"required": true, "type": "string"},
      joining_date: {"required": true, "type": "date"},
      notes: {"type": "string"},
      pay_period: {"enum": ["annual", "monthly", "hourly"], "required": true, "type": "string"},
      responded_at: {"type": "timestamp"},
      response_note: {"type": "string"},
      sent_at: {"type": "timestamp"},
      status: {"default": "draft", "enum": ["draft", "pending_approval", "approved", "sent", "accepted", "declined", "withdrawn", "rejected"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      variable_pay: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "offers_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "offers_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "application_id"}], "name": "offers_one_live", "where": [{"col": "status", "op": "in", "value": ["draft", "pending_approval", "approved", "sent", "accepted"]}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "application_id"], "onDelete": "cascade", "ref": "applications", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "designation_id"], "onDelete": "no_action", "ref": "designations", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(job_title) >= 2) AND (length(job_title) <= 120)))",
      "CHECK ((base_salary > (0)::numeric))",
      "CHECK ((length(variable_pay) <= 300))",
      "CHECK ((length(notes) <= 2000))",
      "CHECK ((length(response_note) <= 1000))",
      "CHECK ((expires_on >= (joining_date - 365)))",
    ],
  },
  onboarding_tasks: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      assignee_membership_id: {"type": "uuid"},
      completed_at: {"type": "timestamp"},
      completed_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      due_on: {"type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      owner: {"enum": ["hr", "manager", "employee", "it"], "required": true, "type": "string"},
      sort: {"default": 0, "required": true, "type": "int"},
      status: {"default": "open", "enum": ["open", "done", "skipped"], "required": true, "type": "string"},
      template_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "onboarding_tasks_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "template_id"], "onDelete": "no_action", "ref": "onboarding_templates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "assignee_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "completed_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "sort"}], "name": "onboarding_tasks_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "assignee_membership_id"}], "name": "onboarding_tasks_assignee", "where": [{"col": "status", "op": "eq", "value": "open"}]},
    ],
    checks: [
      "CHECK (((length(title) >= 1) AND (length(title) <= 200)))",
    ],
  },
  onboarding_templates: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_default: {"default": false, "required": true, "type": "bool"},
      name: {"required": true, "type": "string"},
      tasks: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "onboarding_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "onboarding_templates_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}], "name": "onboarding_templates_one_default", "where": [{"col": "is_default", "op": "true"}, {"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
      "CHECK (((jsonb_typeof(tasks) = 'array'::text) AND ((jsonb_array_length(tasks) >= 1) AND (jsonb_array_length(tasks) <= 60))))",
    ],
  },
  outbox_events: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      attempts: {"default": 0, "required": true, "type": "int"},
      available_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      occurred_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      payload: {"required": true, "type": "json"},
      published_at: {"type": "timestamp"},
      tenant_id: {"type": "uuid"},
      type: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "outbox_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "available_at"}], "name": "outbox_pending", "where": [{"col": "published_at", "op": "null"}]},
    ],
    checks: [
      "CHECK ((type ~ '^[a-z_]+(\\.[a-z_]+)+$'::text))",
    ],
  },
  overtime_claims: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      approval_request_id: {"type": "uuid"},
      computed_minutes: {"required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      minutes: {"required": true, "type": "int"},
      reason: {"type": "string"},
      requested_by_membership_id: {"type": "uuid"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      work_date: {"required": true, "type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "overtime_claims_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "overtime_claims_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "overtime_claims_one_live", "where": [{"col": "status", "op": "in", "value": ["pending", "approved"]}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "overtime_claims_employee_date"},
    ],
    checks: [
      "CHECK (((minutes >= 1) AND (minutes <= 1440)))",
      "CHECK ((length(reason) <= 500))",
    ],
  },
  pay_components: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      archived_at: {"type": "timestamp"},
      code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_basic: {"default": false, "required": true, "type": "bool"},
      is_system: {"default": false, "required": true, "type": "bool"},
      kind: {"enum": ["earning", "deduction"], "required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      pf_wage: {"default": false, "required": true, "type": "bool"},
      prorate: {"default": true, "required": true, "type": "bool"},
      taxable: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "pay_components_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "pay_components_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "pay_components_code"},
      {"cols": [{"col": "tenant_id"}], "name": "pay_components_one_basic", "where": [{"col": "is_basic", "op": "true"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((code ~ '^[A-Z][A-Z0-9_]{1,19}$'::text))",
      "CHECK (((length(name) >= 2) AND (length(name) <= 60)))",
      "CHECK ((length(description) <= 300))",
      "CHECK (((kind = 'earning'::text) OR ((NOT pf_wage) AND (NOT is_basic))))",
    ],
  },
  payroll_adjustments: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], triggers: ["payroll_frozen"],
    columns: {
      amount: {"required": true, "scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["earning", "deduction"], "required": true, "type": "string"},
      label: {"required": true, "type": "string"},
      reason: {"required": true, "type": "string"},
      run_id: {"required": true, "type": "uuid"},
      taxable: {"default": true, "required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "payroll_adjustments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "payroll_adjustments_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "run_id"], "onDelete": "cascade", "ref": "payroll_runs", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(label) >= 2) AND (length(label) <= 60)))",
      "CHECK ((amount > (0)::numeric))",
      "CHECK (((length(reason) >= 3) AND (length(reason) <= 300)))",
    ],
  },
  payroll_items: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], triggers: ["payroll_frozen"],
    columns: {
      computed_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      days_in_period: {"required": true, "type": "int"},
      deductions: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      employed_days: {"required": true, "type": "int"},
      employee_id: {"required": true, "type": "uuid"},
      employer_contributions: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      explanation: {"default": {"json": []}, "required": true, "type": "json"},
      gross: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      hold_reason: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      inputs: {"default": {"json": {}}, "required": true, "type": "json"},
      lines: {"default": {"json": []}, "required": true, "type": "json"},
      lop_days: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      lop_override: {"scale": 2, "type": "decimal"},
      lop_override_reason: {"type": "string"},
      net: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      paid_days: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      reimbursements: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      run_id: {"required": true, "type": "uuid"},
      salary_id: {"type": "uuid"},
      status: {"default": "included", "enum": ["included", "on_hold"], "required": true, "type": "string"},
      taxable: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      tds: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      // State, province or other regional income tax withheld (generic statutory schemes only).
      regional_tax: {"default": 0, "scale": 2, "type": "decimal"},
      tenant_id: {"required": true, "type": "uuid"},
      warnings: {"default": {"json": []}, "required": true, "type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "payroll_items_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "payroll_items_tenant_id_id_key"},
      {"cols": [{"col": "run_id"}, {"col": "employee_id"}], "name": "payroll_items_run_id_employee_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "run_id"], "onDelete": "cascade", "ref": "payroll_runs", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "salary_id"], "onDelete": "no_action", "ref": "employee_salaries", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "payroll_items_employee"},
    ],
    checks: [],
  },
  payroll_runs: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["payroll_frozen"],
    columns: {
      approval_request_id: {"type": "uuid"},
      computed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      currency: {"required": true, "type": "string"},
      deductions: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      employee_count: {"default": 0, "required": true, "type": "int"},
      employer_contributions: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      finalised_at: {"type": "timestamp"},
      gross: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"required": true, "type": "uuid"},
      net: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      pay_date: {"required": true, "type": "date"},
      period_end: {"required": true, "type": "date"},
      period_start: {"required": true, "type": "date"},
      reimbursements: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      status: {"default": "draft", "enum": ["draft", "computed", "pending_approval", "finalised", "cancelled"], "required": true, "type": "string"},
      status_note: {"type": "string"},
      statutory_settings_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "payroll_runs_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "payroll_runs_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "legal_entity_id"}, {"col": "period_start"}], "name": "payroll_runs_one_per_month", "where": [{"col": "status", "op": "ne", "value": "cancelled"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["statutory_settings_id"], "onDelete": "no_action", "ref": "statutory_settings", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((length(status_note) <= 500))",
      "CHECK (((period_end >= period_start) AND ((period_end - period_start) < 31)))",
    ],
  },
  plan_features: {
    access: "shared", grants: ["select"],
    columns: {
      feature_key: {"required": true, "type": "string"},
      limit_value: {"type": "int"},
      plan_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "plan_id"}, {"col": "feature_key"}], "name": "plan_features_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["plan_id"], "onDelete": "cascade", "ref": "plans", "refCols": ["id"]},
      {"cols": ["feature_key"], "onDelete": "no_action", "ref": "features", "refCols": ["key"]},
    ],
    indexes: [],
    checks: [],
  },
  plan_prices: {
    access: "shared", grants: ["select"],
    columns: {
      annual_per_seat_month: {"required": true, "scale": 2, "type": "decimal"},
      currency: {"required": true, "type": "string"},
      monthly_per_seat: {"required": true, "scale": 2, "type": "decimal"},
      plan_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "plan_id"}, {"col": "currency"}], "name": "plan_prices_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["plan_id"], "onDelete": "cascade", "ref": "plans", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((currency ~ '^[A-Z]{3}$'::text))",
      "CHECK ((monthly_per_seat >= (0)::numeric))",
      "CHECK ((annual_per_seat_month >= (0)::numeric))",
    ],
  },
  plan_requests: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      billing_cycle: {"enum": ["monthly", "annual"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      decided_by_admin_id: {"type": "uuid"},
      decision_note: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      message: {"type": "string"},
      plan_id: {"required": true, "type": "uuid"},
      requested_by_label: {"required": true, "type": "string"},
      requested_by_membership_id: {"type": "uuid"},
      seats: {"required": true, "type": "int"},
      status: {"default": "pending", "enum": ["pending", "approved", "declined", "withdrawn"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "plan_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "plan_requests_one_pending", "where": [{"col": "status", "op": "eq", "value": "pending"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["plan_id"], "onDelete": "no_action", "ref": "plans", "refCols": ["id"]},
      {"cols": ["requested_by_membership_id"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
      {"cols": ["decided_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "plan_requests_tenant"},
    ],
    checks: [
      "CHECK ((seats >= 1))",
    ],
  },
  plans: {
    access: "shared", grants: ["select"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      customised_at: {"type": "timestamp"},
      customised_by_admin_id: {"type": "uuid"},
      // Shown more strongly on the websites. Selling points and the text instead of a price are written in the Master Console (2 January 2027).
      highlighted: {"default": false, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_public: {"default": true, "required": true, "type": "bool"},
      key: {"required": true, "type": "string"},
      minimum_seats: {"default": 1, "required": true, "type": "int"},
      name: {"required": true, "type": "string"},
      // Per limit: { policy: 'block' | 'overage', prices: { INR: '0.50' } } (see planBillingUpdate).
      overage: {"default": {"json": {}}, "type": "json"},
      points: {"default": {"json": []}, "type": "string[]"},
      price_text: {"type": "string"},
      quote_only: {"default": false, "required": true, "type": "bool"},
      // Retired: closed to new subscriptions and plan changes into it; clients already on it keep it unchanged.
      retired_at: {"type": "timestamp"},
      sort_order: {"default": 0, "required": true, "type": "int"},
      tagline: {"type": "string"},
      trial_days: {"default": 0, "type": "int"},
      // Modules available during a trial; empty means the whole plan.
      trial_features: {"default": {"json": []}, "type": "string[]"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "plans_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "plans_key_key"},
    ],
    fks: [
      {"cols": ["customised_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((minimum_seats >= 1))",
      "CHECK ((key ~ '^[a-z][a-z0-9_]*$'::text))",
      "CHECK (((trial_days >= 0) AND (trial_days <= 90)))",
    ],
  },
  platform_feature_states: {
    // Console > Feature management: whether each module or part (FEATURE_PARTS) is released for the whole application.
    // "off" and "pending" take it away from every company whatever its plan; records are kept. A feature missing here
    // is active. New features are written as "pending" by the catalogue sync until SAMPLEDGE activates them.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      reason: {"type": "string"},
      state: {"default": "active", "enum": ["active", "off", "pending"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_feature_states_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "platform_feature_states_key"},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "state"}], "name": "platform_feature_states_state"},
    ],
    checks: [],
  },
  platform_feature_labels: {
    // Console > Master configuration (17 December 2026): SAMPLEDGE's own name and description for a module or page
    // (FEATURE_PARTS), shown in every company unless its Super Workspace renamed the menu tab, and whether it is archived
    // (off for everyone and out of the lists until restored; records are kept). A key missing here uses SampCrew's name.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      archived: {"default": false, "required": true, "type": "bool"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_feature_labels_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "platform_feature_labels_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  password_resets: {
    // "Forgot password" by email, for every level: a person in a workspace (Super, HR or Employee Workspace, web or
    // phone) or a SAMPLEDGE Console admin. One row per request, kept as the record the Console (all of them) and each
    // Super Workspace (its own people) read. Only hashes of the link token and the 6-digit code are stored.
    access: "platform", grants: [],
    columns: {
      // Who asked: a workspace sign-in (users) or a Console admin (platform_admins).
      account_kind: {"enum": ["user", "platform_admin"], "required": true, "type": "string"},
      client: {"enum": ["web", "mobile", "api", "console"], "required": true, "type": "string"},
      code_attempts: {"default": 0, "required": true, "type": "int"},
      code_hash: {"type": "string"},
      completed_at: {"type": "timestamp"},
      completed_ip: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The email typed on the forgot-password screen (also when no account has it).
      email: {"required": true, "type": "citext"},
      email_message_id: {"type": "uuid"},
      expires_at: {"required": true, "type": "timestamp"},
      full_name: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      ip: {"type": "string"},
      // Highest level the person holds: console, super, hr or employee (null when no account matched).
      level: {"enum": ["console", "super", "hr", "employee"], "type": "string"},
      sessions_revoked: {"default": 0, "required": true, "type": "int"},
      // pending: email sent, waiting; completed: new password set; replaced: a newer request took over;
      // locked: too many wrong codes; no_account / inactive / limited: nothing was emailed.
      status: {"default": "pending", "enum": ["pending", "completed", "replaced", "locked", "no_account", "inactive", "limited"], "required": true, "type": "string"},
      subject_id: {"type": "uuid"},
      // The workspaces the person belongs to, with their level in each, so a Super Workspace sees its own people's resets.
      tenant_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      tenants: {"default": {"json": []}, "required": true, "type": "json"},
      token_hash: {"type": "string"},
      user_agent: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "password_resets_pkey", "primary": true},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "account_kind"}, {"col": "subject_id"}, {"col": "created_at", "desc": true}], "name": "password_resets_subject"},
      {"cols": [{"col": "tenant_ids"}, {"col": "created_at", "desc": true}], "name": "password_resets_tenant"},
      {"cols": [{"col": "created_at", "desc": true}], "name": "password_resets_created"},
      {"cols": [{"col": "token_hash"}], "name": "password_resets_token"},
    ],
    checks: [],
  },
  platform_admins: {
    access: "platform", grants: [], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email: {"required": true, "type": "citext"},
      failed_login_count: {"default": 0, "required": true, "type": "int"},
      full_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_login_at: {"type": "timestamp"},
      locked_until: {"type": "timestamp"},
      mfa_enabled: {"default": false, "required": true, "type": "bool"},
      mfa_secret_enc: {"type": "string"},
      // Two-step sign-in the admin turned on in Console > Settings (optional, off by default; added by 0660).
      two_step_login: {"default": false, "type": "bool"},
      // Set when another admin (or the recovery command) gave a temporary password: the console asks for a new one.
      must_change_password: {"default": false, "required": true, "type": "bool"},
      password_hash: {"required": true, "type": "string"},
      // A Console role key: a built-in role (super_admin, admin, billing_ops, support, operations, viewer) or a custom
      // role in platform_roles. Its permissions are read from platform_roles on every request.
      role: {"required": true, "type": "string"},
      // Console notifications: muted categories, sound and desktop choices (console.ts ConsoleNotificationPrefs).
      notification_prefs: {"default": {"json": {}}, "type": "json"},
      // Every notification created before this moment counts as read ("Mark all as read").
      notifications_read_before: {"type": "timestamp"},
      // Console bell: the system alerts (key and count) this admin has already seen, so only new ones are marked.
      seen_alerts: {"default": {"json": []}, "type": "string[]"},
      status: {"default": "active", "enum": ["active", "disabled"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_admins_pkey", "primary": true},
      {"cols": [{"col": "email"}], "name": "platform_admins_email_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  platform_integrations: {
    access: "platform", grants: [],
    columns: {
      config_hash: {"required": true, "type": "string"},
      enabled: {"default": false, "required": true, "type": "bool"},
      // Every value lives only here (never in the server's environment); secrets_enc is encrypted with the field key.
      imported_from: {"type": "string[]"},
      key: {"enum": ["ai", "email", "push", "scanning", "mobile_sso", "razorpay", "stripe", "backups", "company_data", "sam_connect"], "required": true, "type": "string"},
      last_test_at: {"type": "timestamp"},
      last_test_detail: {"type": "string"},
      last_test_hash: {"type": "string"},
      last_test_ok: {"type": "bool"},
      secret_hints: {"default": {"json": {}}, "required": true, "type": "json"},
      secrets_enc: {"default": "", "required": true, "type": "string"},
      settings: {"default": {"json": {}}, "type": "json"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
      // Who saved it when no Console admin did: the integrations command or a move from old environment variables.
      updated_by_label: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "key"}], "name": "platform_integrations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  sam_connect_orgs: {
    // SampConnect (SampConnect) provisioning, one row per company (Super Workspace). SampCrew makes the company's
    // SampConnect organization and keeps every login's account in step through SampConnect's partner API. dirty_at:
    // something changed (a login added, suspended, renamed, a level changed) and the company must be synced again;
    // next_attempt_at: when the worker may take it (also its lease, and the back-off after a failure). module_key_enc
    // holds the launch key SampConnect returned once, encrypted with the field key. Never any message. Added by 0670.
    access: "platform", grants: [], touch: true,
    columns: {
      attempts: {"default": 0, "required": true, "type": "int"},
      connect_slug: {"type": "string"},
      connect_tenant_id: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Console switched SampConnect off for this company: its accounts are deactivated, never deleted.
      disabled: {"default": false, "required": true, "type": "bool"},
      // Workplace mode: what Console allows this company's people (chat, voiceCalls, videoCalls, meetings, fullApp;
      // a missing switch is on), and the Super Workspace's own choice within it ({ company, levels: { hr, employee },
      // notify }: which SampConnect notices SampCrew shows). Switches only, never a message.
      allowed: {"default": {"json": {}}, "type": "json"},
      settings: {"default": {"json": {}}, "type": "json"},
      dirty_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      last_success_at: {"type": "timestamp"},
      last_sync_at: {"type": "timestamp"},
      module_key_enc: {"type": "string"},
      next_attempt_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Which version of the organization call was last sent (2: with emailProved, master prompt v2), so every
      // company is sent again once after an upgrade and SampConnect can put old doubles together. Added by 0700.
      org_version: {"default": 0, "required": true, "type": "int"},
      // Hash of the last plan dates sent to SampConnect (PUT /plan), so unchanged plans are not sent again. Added by 0700.
      plan_hash: {"type": "string"},
      // Hash of the last organization call (name, owner and its proved email, status, Console switches), so an
      // unchanged organization is not sent again. Added by 0700.
      org_hash: {"type": "string"},
      // Console admins in this company's SampConnect as guests (not counted in people). Added by 0700.
      guests: {"default": 0, "required": true, "type": "int"},
      people: {"default": {"json": {}}, "required": true, "type": "json"},
      status: {"default": "pending", "enum": ["pending", "synced", "attention", "failed", "not_configured", "disabled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sam_connect_orgs_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "sam_connect_orgs_tenant"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "next_attempt_at"}], "name": "sam_connect_orgs_due"},
    ],
    checks: [],
  },
  sam_connect_guests: {
    // Console admins in each company's SampConnect organization as guests (externalUserId operator:<admin id>, role
    // guest, a direct chat with the company's Super Workspace): no seat, only their own chats. A disabled admin is
    // deactivated, never deleted. Added by 0700.
    access: "platform", grants: [], touch: true,
    columns: {
      admin_id: {"required": true, "type": "uuid"},
      connect_user_id: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email: {"type": "citext"},
      hash: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      name: {"type": "string"},
      status: {"default": "pending", "enum": ["synced", "failed", "deactivated", "pending"], "required": true, "type": "string"},
      synced_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sam_connect_guests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "admin_id"}], "name": "sam_connect_guests_admin"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  sam_connect_people: {
    // One row per SampCrew login (membership) SampCrew gave a SampConnect account: its SampConnect user id, the
    // level it was given, and a hash of what was last sent (name, email, title, role, status), so only changes are
    // sent again. A login that left keeps its row as "deactivated": SampConnect never deletes the account or its
    // messages. Added by 0670.
    access: "platform", grants: [], touch: true,
    columns: {
      connect_user_id: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email: {"type": "citext"},
      hash: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      level: {"default": "employee", "enum": ["super", "hr", "employee"], "required": true, "type": "string"},
      membership_id: {"required": true, "type": "uuid"},
      name: {"type": "string"},
      // The person's own choice of SampConnect notices in SampCrew (within the company's rules). Switches only.
      notify_prefs: {"default": {"json": {}}, "type": "json"},
      // The Super Workspace switched SampConnect off for this person (their account is deactivated, kept). Added by 0700.
      off: {"default": false, "required": true, "type": "bool"},
      outcome: {"type": "string"},
      status: {"default": "pending", "enum": ["synced", "failed", "deactivated", "pending"], "required": true, "type": "string"},
      synced_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      user_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sam_connect_people_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "sam_connect_people_membership"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}], "name": "sam_connect_people_status"},
      {"cols": [{"col": "tenant_id"}, {"col": "user_id"}], "name": "sam_connect_people_user"},
    ],
    checks: [],
  },
  sam_connect_events: {
    // SampConnect provisioning history for Console > SampConnect: each organization and people call, connection test,
    // launch failure and sign-out, with counts and the error in plain words. Never a message. Added by 0670.
    access: "platform", grants: [],
    columns: {
      counts: {"type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"required": true, "type": "string"},
      duration_ms: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      ok: {"required": true, "type": "bool"},
      tenant_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sam_connect_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "created_at", "desc": true}], "name": "sam_connect_events_time"},
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "sam_connect_events_tenant"},
    ],
    checks: [],
  },
  platform_sessions: {
    access: "platform", grants: [],
    columns: {
      admin_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Password-confirmed deletion in the Console: until when this session may run one delete.
      delete_confirmed_until: {"type": "timestamp"},
      expires_at: {"required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      ip: {"type": "string"},
      mfa_verified: {"default": false, "required": true, "type": "bool"},
      // Opened from the Master Samp Console by this person, who signed in there (2 January 2027).
      opened_by: {"type": "string"},
      refresh_token_hash: {"required": true, "type": "string"},
      // "Remember me" (30 November 2026): keep the cookies for the day even when the browser closes.
      remember: {"default": true, "required": true, "type": "bool"},
      revoked_at: {"type": "timestamp"},
      user_agent: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_sessions_pkey", "primary": true},
      {"cols": [{"col": "refresh_token_hash"}], "name": "platform_sessions_refresh_token_hash_key"},
    ],
    fks: [
      {"cols": ["admin_id"], "onDelete": "cascade", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  privacy_requests: {
    access: "tenant", grants: ["insert", "select", "update"], triggers: ["privacy_requests_guard"],
    columns: {
      completed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_by_membership_id: {"type": "uuid"},
      decision_note: {"type": "string"},
      due_on: {"required": true, "type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      export_deleted_at: {"type": "timestamp"},
      export_sha256: {"type": "string"},
      export_storage_key: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["access", "erasure"], "required": true, "type": "string"},
      requested_by_membership_id: {"required": true, "type": "uuid"},
      result: {"type": "json"},
      source: {"required": true, "type": "string"},
      status: {"default": "open", "enum": ["open", "completed", "rejected"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "privacy_requests_pkey", "primary": true},
      {"cols": [{"col": "export_storage_key"}], "name": "privacy_requests_export_storage_key_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "privacy_requests_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "kind"}], "name": "privacy_requests_one_open", "where": [{"col": "status", "op": "eq", "value": "open"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "requested_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "decided_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "due_on"}], "name": "privacy_requests_tenant"},
    ],
    checks: [
      "CHECK (((length(source) >= 3) AND (length(source) <= 300)))",
      "CHECK ((length(decision_note) <= 2000))",
      "CHECK ((export_sha256 ~ '^[0-9a-f]{64}$'::text))",
      "CHECK (((status = 'open'::text) = (completed_at IS NULL)))",
    ],
  },
  profile_change_requests: {
    // Profile updates employees submit for HR to approve (approval type profile_update). Since 1 December 2026 one
    // update holds every change made before Submit: several sections and the photo (version 2). Until Submit it is the
    // employee's draft. Old and new values are kept for comparison; bank and identity numbers are kept encrypted
    // (new_enc) and only masked in old/new.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      approval_request_id: {"type": "uuid"},
      // [{id, section, field, label, old, new, oldFile, newFile, decision, reason}] as shown to HR (sensitive values
      // masked). decision is approved or rejected once HR decides; reason is HR's reason for a rejected change.
      changes: {"default": {"json": []}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      decided_by_membership_id: {"type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      // HR's field-by-field decision, kept while the approval chain finishes: {changeId: {decision, reason}}.
      field_decisions: {"type": "json"},
      // [{at, by, action, remarks}].
      history: {"default": {"json": []}, "required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Version 2: {section: data} for every section in the update; for bank and identity the same map is encrypted
      // (new_enc) instead. Version 1 (older rows): the one section's data.
      new_data: {"type": "json"},
      new_enc: {"type": "string"},
      note: {"type": "string"},
      // A new photo in the update: {key, contentType, size}, stored but not shown on the profile until approved.
      photo: {"type": "json"},
      remarks: {"type": "string"},
      requested_by_membership_id: {"required": true, "type": "uuid"},
      // The first section in the update (version 1: the only one).
      section: {"enum": ["personal", "address", "emergency", "education", "employment", "skills", "bank", "identity", "photo"], "type": "string"},
      // Every section in the update, in profile order ("photo" for a new photo).
      sections: {"default": {"json": []}, "required": true, "type": "string[]"},
      status: {"default": "pending", "enum": ["draft", "pending", "approved", "partly_approved", "rejected", "info_requested", "cancelled", "superseded"], "required": true, "type": "string"},
      submitted_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "profile_change_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "profile_change_requests_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "profile_change_requests_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at", "desc": true}], "name": "profile_change_requests_status"},
    ],
    checks: [],
  },
  push_messages: {
    access: "tenant", grants: ["insert"],
    columns: {
      attempts: {"default": 0, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_error: {"type": "string"},
      mobile_device_id: {"required": true, "type": "uuid"},
      next_attempt_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      notification_id: {"required": true, "type": "uuid"},
      sent_at: {"type": "timestamp"},
      // Sent without a sound (the person or the organisation turned sound off for this category).
      silent: {"type": "bool"},
      // Category and priority (no personal data), so the phone picks the Android channel and its sound.
      category: {"type": "string"},
      priority: {"type": "string"},
      status: {"default": "queued", "enum": ["queued", "sent", "failed", "skipped"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      ticket_id: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "push_messages_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "mobile_device_id"], "onDelete": "cascade", "ref": "mobile_devices", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "next_attempt_at"}], "name": "push_messages_queue", "where": [{"col": "status", "op": "eq", "value": "queued"}]},
    ],
    checks: [],
  },
  recognitions: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      from_employee_id: {"required": true, "type": "uuid"},
      hidden_at: {"type": "timestamp"},
      hidden_by_membership_id: {"type": "uuid"},
      hidden_reason: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      message: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_employee_id: {"required": true, "type": "uuid"},
      value_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "recognitions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "recognitions_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "from_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "to_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "value_id"], "onDelete": "no_action", "ref": "company_values", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "hidden_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "recognitions_feed"},
      {"cols": [{"col": "tenant_id"}, {"col": "to_employee_id"}, {"col": "created_at", "desc": true}], "name": "recognitions_to"},
    ],
    checks: [
      "CHECK (((length(message) >= 3) AND (length(message) <= 500)))",
      "CHECK ((from_employee_id <> to_employee_id))",
      "CHECK (((hidden_at IS NULL) OR (hidden_reason IS NOT NULL)))",
    ],
  },
  recruitment_stages: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["new", "screen", "interview", "offer", "hired"], "required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      position: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "recruitment_stages_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "recruitment_stages_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "recruitment_stages_name", "where": [{"col": "archived_at", "op": "null"}]},
      {"cols": [{"col": "tenant_id"}], "name": "recruitment_stages_one_new", "where": [{"col": "kind", "op": "eq", "value": "new"}, {"col": "archived_at", "op": "null"}]},
      {"cols": [{"col": "tenant_id"}], "name": "recruitment_stages_one_hired", "where": [{"col": "kind", "op": "eq", "value": "hired"}, {"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 40)))",
    ],
  },
  requisition_number_series: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      next_value: {"default": 1, "required": true, "type": "int"},
      padding: {"default": 4, "required": true, "type": "int"},
      prefix: {"default": "REQ-", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "requisition_number_series_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((length(prefix) <= 10))",
      "CHECK (((padding >= 1) AND (padding <= 8)))",
    ],
  },
  requisition_skills: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      min_level: {"required": true, "type": "int"},
      requisition_id: {"required": true, "type": "uuid"},
      skill_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "requisition_id"}, {"col": "skill_id"}], "name": "requisition_skills_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "requisition_id"], "onDelete": "cascade", "ref": "job_requisitions", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "skill_id"], "onDelete": "cascade", "ref": "skills", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "skill_id"}], "name": "requisition_skills_skill"},
    ],
    checks: [
      "CHECK (((min_level >= 1) AND (min_level <= 4)))",
    ],
  },
  retention_policies: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      exited_erasure_years: {"type": "int"},
      export_days: {"default": 30, "required": true, "type": "int"},
      sign_in_log_days: {"default": 90, "required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "retention_policies_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "updated_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((exited_erasure_years >= 1) AND (exited_erasure_years <= 30)))",
      "CHECK (((export_days >= 1) AND (export_days <= 365)))",
      "CHECK (((sign_in_log_days >= 7) AND (sign_in_log_days <= 3650)))",
    ],
  },
  retention_runs: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      ran_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      result: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "retention_runs_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "ran_at", "desc": true}], "name": "retention_runs_tenant"},
    ],
    checks: [
      "CHECK ((jsonb_typeof(result) = 'object'::text))",
    ],
  },
  review_calibrations: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      by_membership_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      from_rating: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      reason: {"required": true, "type": "string"},
      review_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      to_rating: {"required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "review_calibrations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id", "by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "review_id"], "onDelete": "cascade", "ref": "reviews", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "review_id"}, {"col": "created_at"}], "name": "review_calibrations_review"},
    ],
    checks: [
      "CHECK (((length(reason) >= 5) AND (length(reason) <= 1000)))",
    ],
  },
  review_cycles: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      calibration_started_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      department_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      launched_at: {"type": "timestamp"},
      legal_entity_id: {"type": "uuid"},
      manager_due: {"type": "date"},
      name: {"required": true, "type": "string"},
      peer_feedback: {"default": false, "required": true, "type": "bool"},
      period_end: {"required": true, "type": "date"},
      period_start: {"required": true, "type": "date"},
      questions: {"required": true, "type": "json"},
      rating_scale: {"required": true, "type": "json"},
      released_at: {"type": "timestamp"},
      self_due: {"type": "date"},
      self_review: {"default": true, "required": true, "type": "bool"},
      status: {"default": "draft", "enum": ["draft", "active", "calibration", "released"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "review_cycles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "review_cycles_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 3) AND (length(name) <= 120)))",
      "CHECK ((period_end >= period_start))",
      "CHECK (((jsonb_typeof(questions) = 'array'::text) AND (jsonb_typeof(rating_scale) = 'array'::text)))",
    ],
  },
  review_feedback: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], triggers: ["review_feedback_guard"],
    columns: {
      answers: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      requested_by_membership_id: {"required": true, "type": "uuid"},
      review_id: {"required": true, "type": "uuid"},
      reviewer_employee_id: {"required": true, "type": "uuid"},
      status: {"default": "requested", "enum": ["requested", "submitted", "declined", "withdrawn"], "required": true, "type": "string"},
      submitted_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "review_feedback_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "review_feedback_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "review_id"}, {"col": "reviewer_employee_id"}], "name": "review_feedback_tenant_id_review_id_reviewer_employee_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "review_id"], "onDelete": "cascade", "ref": "reviews", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "reviewer_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "requested_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "reviewer_employee_id"}, {"col": "status"}], "name": "review_feedback_reviewer"},
    ],
    checks: [],
  },
  reviews: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true, triggers: ["reviews_guard"],
    columns: {
      acknowledged_at: {"type": "timestamp"},
      calibrated_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      cycle_id: {"required": true, "type": "uuid"},
      employee_comment: {"type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      excluded: {"default": false, "required": true, "type": "bool"},
      excluded_reason: {"type": "string"},
      final_rating: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      manager_answers: {"default": {"json": {}}, "required": true, "type": "json"},
      manager_employee_id: {"type": "uuid"},
      manager_rating: {"type": "int"},
      manager_status: {"default": "pending", "enum": ["pending", "submitted"], "required": true, "type": "string"},
      manager_submitted_at: {"type": "timestamp"},
      manager_submitted_by: {"type": "uuid"},
      released_at: {"type": "timestamp"},
      self_answers: {"default": {"json": {}}, "required": true, "type": "json"},
      self_rating: {"type": "int"},
      self_status: {"default": "pending", "enum": ["not_required", "pending", "submitted"], "required": true, "type": "string"},
      self_submitted_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "reviews_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "reviews_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "cycle_id"}, {"col": "employee_id"}], "name": "reviews_tenant_id_cycle_id_employee_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "cycle_id"], "onDelete": "cascade", "ref": "review_cycles", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "manager_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "manager_submitted_by"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "manager_employee_id"}], "name": "reviews_manager"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "reviews_employee"},
    ],
    checks: [
      "CHECK ((length(employee_comment) <= 2000))",
      "CHECK (((manager_employee_id IS NULL) OR (manager_employee_id <> employee_id)))",
      "CHECK (((NOT excluded) OR (excluded_reason IS NOT NULL)))",
    ],
  },
  role_assignments: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      constraints: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      granted_by: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      role_id: {"required": true, "type": "uuid"},
      source: {"default": "manual", "enum": ["manual", "scim", "hr_workspace"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "role_assignments_pkey", "primary": true},
      {"cols": [{"col": "membership_id"}, {"col": "role_id"}], "name": "role_assignments_membership_id_role_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "role_id"], "onDelete": "cascade", "ref": "roles", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "role_id"}], "name": "role_assignments_role"},
    ],
    checks: [
      "CHECK ((jsonb_typeof(constraints) = 'object'::text))",
    ],
  },
  role_permissions: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      permission: {"required": true, "type": "string"},
      role_id: {"required": true, "type": "uuid"},
      scope: {"enum": ["own", "team", "department", "entity", "tenant"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "role_id"}, {"col": "permission"}], "name": "role_permissions_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "role_id"], "onDelete": "cascade", "ref": "roles", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((permission ~ '^[a-z]+(:[a-z]+)+$'::text))",
    ],
  },
  roles: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_system: {"default": false, "required": true, "type": "bool"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      // System roles: the template grants the workspace has already been given (syncSystemRolesMongo adds only new
      // ones, so a grant HR removed is not put back), and when HR last changed the role's grants.
      template_grants: {"type": "string[]"},
      customised_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "roles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "roles_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "roles_tenant_id_key_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((key ~ '^[a-z][a-z0-9_]{2,40}$'::text))",
    ],
  },
  rosters: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      department_id: {"type": "uuid"},
      end_date: {"required": true, "type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      location_id: {"type": "uuid"},
      name: {"required": true, "type": "string"},
      published_at: {"type": "timestamp"},
      published_by: {"type": "uuid"},
      start_date: {"required": true, "type": "date"},
      status: {"default": "draft", "enum": ["draft", "published"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "rosters_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "rosters_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "location_id"], "onDelete": "no_action", "ref": "locations", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 120)))",
      "CHECK (((end_date >= start_date) AND ((end_date - start_date) <= 62)))",
    ],
  },
  salary_structure_lines: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      calc: {"enum": ["fixed", "percent_of_ctc", "percent_of_basic", "balance"], "required": true, "type": "string"},
      component_id: {"required": true, "type": "uuid"},
      position: {"required": true, "type": "int"},
      structure_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      value: {"default": 0, "required": true, "scale": 4, "type": "decimal"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "structure_id"}, {"col": "component_id"}], "name": "salary_structure_lines_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "structure_id"], "onDelete": "cascade", "ref": "salary_structures", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "component_id"], "onDelete": "no_action", "ref": "pay_components", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((value >= (0)::numeric))",
    ],
  },
  salary_structures: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "salary_structures_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "salary_structures_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "salary_structures_name", "where": [{"col": "archived_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 80)))",
      "CHECK ((length(description) <= 300))",
    ],
  },
  saved_views: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_default: {"default": false, "required": true, "type": "bool"},
      membership_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      page: {"enum": ["employees", "candidates", "candidate_crm"], "required": true, "type": "string"},
      state: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "saved_views_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "page"}, {"col": "name"}], "name": "saved_views_tenant_id_membership_id_page_name_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "page"}], "name": "saved_views_one_default", "where": [{"col": "is_default", "op": "true"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 60)))",
      "CHECK ((jsonb_typeof(state) = 'object'::text))",
    ],
  },
  scim_events: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      membership_id: {"type": "uuid"},
      method: {"enum": ["GET", "POST", "PUT", "PATCH", "DELETE"], "required": true, "type": "string"},
      path: {"required": true, "type": "string"},
      status: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "scim_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "scim_events_tenant"},
    ],
    checks: [
      "CHECK ((length(path) <= 300))",
      "CHECK ((length(detail) <= 500))",
    ],
  },
  scim_group_members: {
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      group_id: {"required": true, "type": "uuid"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "group_id"}, {"col": "membership_id"}], "name": "scim_group_members_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "group_id"], "onDelete": "cascade", "ref": "scim_groups", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "scim_group_members_membership"},
    ],
    checks: [],
  },
  scim_groups: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Limits on the level the group gives (see LevelConstraints in packages/contracts/src/roles.ts).
      constraints: {"default": {"json": {}}, "required": true, "type": "json"},
      display_name: {"required": true, "type": "string"},
      external_id: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      role_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "scim_groups_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "scim_groups_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "display_name"}], "name": "scim_groups_tenant_id_display_name_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "external_id"}], "name": "scim_groups_tenant_id_external_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "role_id"], "onDelete": "set_null", "ref": "roles", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(display_name) >= 1) AND (length(display_name) <= 200)))",
      "CHECK ((length(external_id) <= 200))",
    ],
  },
  scim_tokens: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_used_at: {"type": "timestamp"},
      prefix: {"required": true, "type": "string"},
      revoked_at: {"type": "timestamp"},
      secret_hash: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      use_count: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "scim_tokens_pkey", "primary": true},
      {"cols": [{"col": "prefix"}], "name": "scim_tokens_prefix_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "scim_tokens_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}], "name": "scim_tokens_one_active", "where": [{"col": "revoked_at", "op": "null"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((prefix ~ '^[a-z0-9]{10}$'::text))",
      "CHECK ((length(secret_hash) = 64))",
    ],
  },
  // One Sampledge account for every application (docs/ops/sampledge-account.md). Added 2 January 2027.
  sampledge_links: {
    // Which Sampledge account belongs to which person here. Never by email: an email can change.
    access: "platform", grants: [],
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The email of the Sampledge account when it was connected, only to show it.
      email: {"type": "citext"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      issuer: {"required": true, "type": "string"},
      sub: {"required": true, "type": "string"},
      user_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sampledge_links_pkey", "primary": true},
      {"cols": [{"col": "issuer"}, {"col": "sub"}], "name": "sampledge_links_person"},
      {"cols": [{"col": "user_id"}], "name": "sampledge_links_user"},
    ],
    fks: [
      {"cols": ["user_id"], "onDelete": "cascade", "ref": "users", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  sampledge_logins: {
    // Sign-ins with a Sampledge account: ten minutes to finish, once, in the browser that started. Kept 30 days as the
    // list of recent sign-ins; the ID token only until the session starts.
    access: "platform", grants: [],
    columns: {
      binding_hash: {"required": true, "type": "string"},
      button: {"type": "string"},
      client_id: {"required": true, "type": "string"},
      code_verifier_enc: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"type": "string"},
      email: {"type": "citext"},
      expires_at: {"required": true, "type": "timestamp"},
      finished_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      id_token_enc: {"type": "string"},
      invitation_id: {"type": "uuid"},
      issuer: {"required": true, "type": "string"},
      // Set while the person still has to enter their SampCrew password once.
      link_hash: {"type": "string"},
      nonce: {"required": true, "type": "string"},
      purpose: {"enum": ["login", "link"], "required": true, "type": "string"},
      result: {"enum": ["signed-in", "refused"], "type": "string"},
      return_to: {"type": "string"},
      session_id: {"type": "uuid"},
      sid: {"type": "string"},
      state_hash: {"required": true, "type": "string"},
      sub: {"type": "string"},
      used_at: {"type": "timestamp"},
      user_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sampledge_logins_pkey", "primary": true},
      {"cols": [{"col": "state_hash"}], "name": "sampledge_logins_state"},
    ],
    fks: [
      {"cols": ["user_id"], "onDelete": "cascade", "ref": "users", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "finished_at", "desc": true}], "name": "sampledge_logins_recent"},
      {"cols": [{"col": "created_at"}], "name": "sampledge_logins_created"},
      {"cols": [{"col": "link_hash"}], "name": "sampledge_logins_link"},
    ],
    checks: [],
  },
  sampledge_people: {
    // Who was suspended or reactivated everywhere, by the Master Samp Console. Kept also for people without an account here.
    access: "platform", grants: [],
    columns: {
      active: {"required": true, "type": "bool"},
      // Orders the messages: one older than this is ignored.
      at: {"required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      issuer: {"required": true, "type": "string"},
      sub: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sampledge_people_pkey", "primary": true},
      {"cols": [{"col": "issuer"}, {"col": "sub"}], "name": "sampledge_people_person"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  sampledge_sessions: {
    // Which sessions (by family, so a refresh keeps it) began with a Sampledge account, to end them together.
    access: "platform", grants: [],
    columns: {
      expires_at: {"required": true, "type": "timestamp"},
      family_id: {"required": true, "type": "uuid"},
      id_token_enc: {"type": "string"},
      issuer: {"required": true, "type": "string"},
      sid: {"type": "string"},
      sub: {"required": true, "type": "string"},
      user_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "family_id"}], "name": "sampledge_sessions_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["user_id"], "onDelete": "cascade", "ref": "users", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "issuer"}, {"col": "sub"}], "name": "sampledge_sessions_person"},
      {"cols": [{"col": "issuer"}, {"col": "sid"}], "name": "sampledge_sessions_sid"},
      {"cols": [{"col": "expires_at"}], "name": "sampledge_sessions_expires"},
    ],
    checks: [],
  },
  sessions: {
    access: "platform", grants: [],
    columns: {
      client: {"default": "web", "enum": ["web", "mobile", "api"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Password-confirmed deletion: until when this session may run one delete (set by POST /me/delete-confirmation).
      delete_confirmed_until: {"type": "timestamp"},
      expires_at: {"required": true, "type": "timestamp"},
      // Web Portal (30 November 2026): when the whole sign-in ends, one day after it began; refreshing never moves it.
      family_expires_at: {"type": "timestamp"},
      family_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      ip: {"type": "string"},
      // When the person last used SampCrew (POST /auth/activity), carried across refreshes: the automatic sign-out clock.
      last_active_at: {"type": "timestamp"},
      last_used_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // Where the person was when they signed in (issue #86): read once by the browser or app after sign-in, when the
      // company reads locations and the person allowed it. Null: not shared.
      latitude: {"scale": 6, "type": "decimal"},
      longitude: {"scale": 6, "type": "decimal"},
      location_accuracy_m: {"type": "int"},
      located_at: {"type": "timestamp"},
      location_status: {"enum": ["shared", "denied", "unavailable"], "type": "string"},
      mfa_verified: {"default": false, "required": true, "type": "bool"},
      refresh_token_hash: {"required": true, "type": "string"},
      // "Remember me" (30 November 2026): keep the cookies for the day even when the browser closes.
      remember: {"default": true, "required": true, "type": "bool"},
      revoked_at: {"type": "timestamp"},
      revoked_reason: {"type": "string"},
      rotated_at: {"type": "timestamp"},
      tenant_id: {"type": "uuid"},
      user_agent: {"type": "string"},
      user_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sessions_pkey", "primary": true},
      {"cols": [{"col": "refresh_token_hash"}], "name": "sessions_refresh_token_hash_key"},
    ],
    fks: [
      {"cols": ["user_id"], "onDelete": "cascade", "ref": "users", "refCols": ["id"]},
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "user_id"}], "name": "sessions_user", "where": [{"col": "revoked_at", "op": "null"}]},
      {"cols": [{"col": "family_id"}], "name": "sessions_family"},
    ],
    checks: [],
  },
  shift_assignments: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      roster_id: {"type": "uuid"},
      shift_template_id: {"type": "uuid"},
      source: {"default": "manual", "enum": ["manual", "roster", "swap"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      work_date: {"required": true, "type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "shift_assignments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "shift_assignments_tenant_id_employee_id_work_date_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "shift_template_id"], "onDelete": "no_action", "ref": "shift_templates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "roster_id"], "onDelete": "cascade", "ref": "rosters", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "work_date"}], "name": "shift_assignments_date"},
    ],
    checks: [],
  },
  shift_swap_requests: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      approval_request_id: {"type": "uuid"},
      counterpart_date: {"required": true, "type": "date"},
      counterpart_employee_id: {"required": true, "type": "uuid"},
      counterpart_shift_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      reason: {"type": "string"},
      requested_by_membership_id: {"type": "uuid"},
      requester_employee_id: {"required": true, "type": "uuid"},
      requester_shift_id: {"type": "uuid"},
      status: {"default": "awaiting_colleague", "enum": ["awaiting_colleague", "pending", "approved", "rejected", "declined", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      work_date: {"required": true, "type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "shift_swap_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "shift_swap_requests_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "requester_employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "counterpart_employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((length(reason) <= 500))",
      "CHECK ((requester_employee_id <> counterpart_employee_id))",
    ],
  },
  shift_templates: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      break_minutes: {"default": 0, "required": true, "type": "int"},
      code: {"required": true, "type": "string"},
      color: {"default": "#0f766e", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      end_time: {"required": true, "type": "time"},
      // Flexible timing (1 December 2026): people may start up to this many minutes after start_time and are late only
      // after that; a full day is then full_day_minutes from their own start. 0 (or none): a fixed timing.
      flex_minutes: {"default": 0, "type": "int"},
      full_day_minutes: {"default": 480, "required": true, "type": "int"},
      grace_early_minutes: {"default": 10, "required": true, "type": "int"},
      grace_late_minutes: {"default": 10, "required": true, "type": "int"},
      half_day_minutes: {"default": 240, "required": true, "type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      overtime_enabled: {"default": false, "required": true, "type": "bool"},
      overtime_min_minutes: {"default": 30, "required": true, "type": "int"},
      start_time: {"required": true, "type": "time"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "shift_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "shift_templates_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "shift_templates_tenant_id_code_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((code ~ '^[A-Z0-9_-]{1,12}$'::text))",
      "CHECK (((length(name) >= 1) AND (length(name) <= 80)))",
      "CHECK (((break_minutes >= 0) AND (break_minutes <= 240)))",
      "CHECK (((grace_late_minutes >= 0) AND (grace_late_minutes <= 240)))",
      "CHECK (((grace_early_minutes >= 0) AND (grace_early_minutes <= 240)))",
      "CHECK (((half_day_minutes >= 0) AND (half_day_minutes <= 1440)))",
      "CHECK (((full_day_minutes >= 0) AND (full_day_minutes <= 1440)))",
      "CHECK (((overtime_min_minutes >= 0) AND (overtime_min_minutes <= 600)))",
      "CHECK ((color ~ '^#[0-9a-fA-F]{6}$'::text))",
      "CHECK ((start_time <> end_time))",
      "CHECK ((half_day_minutes <= full_day_minutes))",
    ],
  },
  signature_agents: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      agent_version: {"type": "string"},
      computer_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_applied_at: {"type": "timestamp"},
      last_applied_version: {"type": "string"},
      last_error: {"type": "string"},
      last_ip: {"type": "string"},
      last_seen_at: {"type": "timestamp"},
      last_trigger: {"enum": ["install", "scheduled", "manual"], "type": "string"},
      name: {"required": true, "type": "string"},
      outlook_versions: {"default": {"json": []}, "required": true, "type": "string[]"},
      revoked_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      token_hash: {"required": true, "type": "string"},
      token_hint: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "signature_agents_pkey", "primary": true},
      {"cols": [{"col": "token_hash"}], "name": "signature_agents_token_hash_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["created_by"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "signature_agents_employee", "where": [{"col": "revoked_at", "op": "null"}]},
    ],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 80)))",
    ],
  },
  signature_banners: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      bg_color: {"default": "#1F3A93", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by: {"type": "uuid"},
      enabled: {"default": true, "required": true, "type": "bool"},
      ends_on: {"type": "date"},
      fg_color: {"default": "#FFFFFF", "required": true, "type": "string"},
      icon: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      image_content_type: {"enum": ["image/png", "image/jpeg", "image/gif"], "type": "string"},
      image_height: {"type": "int"},
      image_key: {"type": "string"},
      image_updated_at: {"type": "timestamp"},
      image_width: {"type": "int"},
      link_url: {"type": "string"},
      message: {"required": true, "type": "string"},
      occasion_key: {"type": "string"},
      position: {"default": "below", "required": true, "type": "string"},
      starts_on: {"type": "date"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "signature_banners_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "occasion_key"}], "name": "signature_banners_occasion", "where": [{"col": "occasion_key", "op": "notnull"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["created_by"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((occasion_key IS NULL) OR (occasion_key ~ '^[a-z0-9-]{1,40}$'::text)))",
      "CHECK (((length(title) >= 1) AND (length(title) <= 80)))",
      "CHECK (((length(message) >= 1) AND (length(message) <= 200)))",
      "CHECK (((icon IS NULL) OR (length(icon) <= 16)))",
      "CHECK ((bg_color ~ '^#[0-9a-fA-F]{6}$'::text))",
      "CHECK ((fg_color ~ '^#[0-9a-fA-F]{6}$'::text))",
      "CHECK (((link_url IS NULL) OR ((link_url ~ '^https?://'::text) AND (length(link_url) <= 300))))",
      "CHECK ((\"position\" = ANY (ARRAY['above'::text, 'below'::text])))",
      "CHECK (((image_width >= 1) AND (image_width <= 10000)))",
      "CHECK (((image_height >= 1) AND (image_height <= 10000)))",
      "CHECK ((((starts_on IS NULL) = (ends_on IS NULL)) AND ((ends_on IS NULL) OR (ends_on >= starts_on))))",
      "CHECK (((occasion_key IS NOT NULL) OR (starts_on IS NOT NULL)))",
      "CHECK (((image_key IS NULL) = (image_content_type IS NULL)))",
    ],
  },
  signature_settings: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      accent_color: {"default": "#E8833A", "required": true, "type": "string"},
      address: {"type": "string"},
      allow_employee_sync_choice: {"default": true, "required": true, "type": "bool"},
      brand_color: {"default": "#1F3A93", "required": true, "type": "string"},
      company_name: {"type": "string"},
      default_template: {"default": "classic", "required": true, "type": "string"},
      disclaimer: {"type": "string"},
      lock_template: {"default": false, "required": true, "type": "bool"},
      logo_content_type: {"enum": ["image/png", "image/jpeg"], "type": "string"},
      logo_height: {"type": "int"},
      logo_key: {"type": "string"},
      logo_updated_at: {"type": "timestamp"},
      logo_width: {"type": "int"},
      phone: {"type": "string"},
      social: {"default": {"json": {}}, "required": true, "type": "json"},
      sync_mode: {"default": "auto", "enum": ["auto", "manual"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by: {"type": "uuid"},
      website: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "signature_settings_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["updated_by"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((brand_color ~ '^#[0-9a-fA-F]{6}$'::text))",
      "CHECK ((accent_color ~ '^#[0-9a-fA-F]{6}$'::text))",
      "CHECK (((company_name IS NULL) OR (length(company_name) <= 160)))",
      "CHECK (((website IS NULL) OR ((website ~ '^https?://'::text) AND (length(website) <= 300))))",
      "CHECK (((phone IS NULL) OR (length(phone) <= 40)))",
      "CHECK (((address IS NULL) OR (length(address) <= 300)))",
      "CHECK (((disclaimer IS NULL) OR (length(disclaimer) <= 1000)))",
      "CHECK (((logo_width >= 1) AND (logo_width <= 10000)))",
      "CHECK (((logo_height >= 1) AND (logo_height <= 10000)))",
      "CHECK (((logo_key IS NULL) = (logo_content_type IS NULL)))",
    ],
  },
  skills: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      // Disabled in Master data: no longer offered in dropdowns and imports; people who hold it keep it.
      archived_at: {"type": "timestamp"},
      category: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Kept as typed ("SQL", "TypeScript"); unique without regard to case.
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "skills_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "skills_tenant_id_name_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "skills_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length((name)::text) >= 2) AND (length((name)::text) <= 60)))",
      "CHECK ((length(category) <= 60))",
    ],
  },
  sso_connections: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      client_id: {"type": "string"},
      client_secret_enc: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      domains: {"required": true, "type": "string[]"},
      enforced: {"default": false, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      issuer: {"required": true, "type": "string"},
      jit_provisioning: {"default": false, "required": true, "type": "bool"},
      protocol: {"default": "oidc", "enum": ["oidc", "saml"], "required": true, "type": "string"},
      saml_cert_expires_at: {"type": "timestamp"},
      saml_cert_fingerprint: {"type": "string"},
      saml_idp_cert: {"type": "string"},
      saml_sso_url: {"type": "string"},
      status: {"default": "draft", "enum": ["draft", "active", "disabled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      verified_at: {"type": "timestamp"},
      verified_email: {"type": "citext"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "sso_connections_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "sso_connections_tenant_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "sso_connections_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(client_id) >= 1) AND (length(client_id) <= 300)))",
      "CHECK (((cardinality(domains) >= 1) AND (cardinality(domains) <= 20)))",
      "CHECK (((NOT enforced) OR (status = 'active'::text)))",
      "CHECK (((status = 'draft'::text) OR (verified_at IS NOT NULL)))",
      "CHECK ((((length(issuer) >= 1) AND (length(issuer) <= 500)) AND ((protocol = 'saml'::text) OR (issuer ~ '^https?://'::text))))",
      "CHECK (((length(saml_sso_url) <= 1000) AND (saml_sso_url ~ '^https?://'::text)))",
      "CHECK ((length(saml_idp_cert) <= 20000))",
      "CHECK ((saml_cert_fingerprint ~ '^[0-9A-F:]{95}$'::text))",
      "CHECK ((((protocol = 'oidc'::text) AND (client_id IS NOT NULL) AND (client_secret_enc IS NOT NULL)) OR ((protocol = 'saml'::text) AND (saml_sso_url IS NOT NULL) AND (saml_idp_cert IS NOT NULL) AND (saml_cert_fingerprint IS NOT NULL))))",
    ],
  },
  sso_domains: {
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      domain: {"required": true, "type": "citext"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "domain"}], "name": "sso_domains_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((domain ~ '^[a-z0-9.-]+\\.[a-z]{2,}$'::citext))",
    ],
  },
  sso_handoffs: {
    access: "tenant", grants: [],
    columns: {
      app_challenge: {"required": true, "type": "string"},
      code_hash: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      expires_at: {"required": true, "type": "timestamp"},
      membership_id: {"required": true, "type": "uuid"},
      mfa: {"required": true, "type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
      used_at: {"type": "timestamp"},
      user_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "code_hash"}], "name": "sso_handoffs_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["user_id"], "onDelete": "cascade", "ref": "users", "refCols": ["id"]},
      {"cols": ["tenant_id", "membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((length(code_hash) = 64))",
      "CHECK ((app_challenge ~ '^[A-Za-z0-9_-]{43}$'::text))",
    ],
  },
  sso_login_states: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      app_challenge: {"type": "string"},
      client: {"default": "web", "enum": ["web", "mobile"], "required": true, "type": "string"},
      code_verifier_enc: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      expires_at: {"required": true, "type": "timestamp"},
      nonce: {"required": true, "type": "string"},
      protocol: {"default": "oidc", "enum": ["oidc", "saml"], "required": true, "type": "string"},
      purpose: {"enum": ["login", "test"], "required": true, "type": "string"},
      return_to: {"type": "string"},
      started_by_membership_id: {"type": "uuid"},
      state_hash: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      used_at: {"type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "state_hash"}], "name": "sso_login_states_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "expires_at"}], "name": "sso_login_states_expiry"},
    ],
    checks: [
      "CHECK ((length(state_hash) = 64))",
      "CHECK ((length(return_to) <= 300))",
      "CHECK ((app_challenge ~ '^[A-Za-z0-9_-]{43}$'::text))",
    ],
  },
  staffing_bids: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      approval_request_id: {"type": "uuid"},
      approved_at: {"type": "timestamp"},
      client_id: {"required": true, "type": "uuid"},
      code: {"required": true, "type": "string"},
      contract_revenue: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      cover_note: {"default": "", "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"default": "INR", "required": true, "type": "string"},
      decided_at: {"type": "timestamp"},
      duration_months: {"required": true, "type": "int"},
      fees: {"default": {"json": []}, "required": true, "type": "json"},
      headcount: {"default": 0, "required": true, "type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"required": true, "type": "uuid"},
      margin_pct: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      mode: {"default": "advanced", "enum": ["quick", "advanced"], "required": true, "type": "string"},
      monthly_revenue: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      on_cost_pct: {"required": true, "scale": 2, "type": "decimal"},
      outcome_reason: {"type": "string"},
      overhead_pct: {"required": true, "scale": 2, "type": "decimal"},
      owner_membership_id: {"required": true, "type": "uuid"},
      rate_card_id: {"type": "uuid"},
      sent_at: {"type": "timestamp"},
      start_date: {"required": true, "type": "date"},
      status: {"default": "draft", "enum": ["draft", "pending_approval", "approved", "rejected", "sent", "won", "lost", "withdrawn"], "required": true, "type": "string"},
      submitted_at: {"type": "timestamp"},
      target_margin_pct: {"required": true, "scale": 2, "type": "decimal"},
      template_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      terms: {"default": "", "required": true, "type": "string"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      valid_until: {"type": "date"},
      version: {"default": 1, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "staffing_bids_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "staffing_bids_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "staffing_bids_tenant_id_code_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "client_id"], "onDelete": "no_action", "ref": "clients", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "template_id"], "onDelete": "no_action", "ref": "bid_templates", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "owner_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "rate_card_id"], "onDelete": "no_action", "ref": "bid_rate_cards", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "updated_at", "desc": true}], "name": "staffing_bids_list"},
      {"cols": [{"col": "tenant_id"}, {"col": "client_id"}], "name": "staffing_bids_client"},
    ],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 160)))",
      "CHECK (((duration_months >= 1) AND (duration_months <= 120)))",
      "CHECK (((target_margin_pct >= (0)::numeric) AND (target_margin_pct < (100)::numeric)))",
      "CHECK ((jsonb_typeof(fees) = 'array'::text))",
    ],
  },
  statutory_packs: {
    // Country packs: the starting values a legal entity in that country gets for its statutory settings. Copied from
    // SampCrew's built-in packs on every deploy (only while not customised); SAMPLEDGE edits or adds them in the Console.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      basis: {"required": true, "type": "string"},
      built_in: {"default": false, "required": true, "type": "bool"},
      country: {"required": true, "type": "string"},
      country_code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"required": true, "type": "string"},
      customised_at: {"type": "timestamp"},
      customised_by_admin_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      settings: {"required": true, "type": "json"},
      summary: {"default": "", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "statutory_packs_pkey", "primary": true},
      {"cols": [{"col": "country_code"}], "name": "statutory_packs_country_code_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  statutory_settings: {
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      // The legal entity's country when the settings were saved: India's scheme for IN, the generic scheme elsewhere. Older rows (India only) have none.
      country_code: {"type": "string"},
      effective_from: {"required": true, "type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"required": true, "type": "uuid"},
      lop_source: {"default": "attendance_and_leave", "enum": ["attendance_and_leave", "leave_only"], "required": true, "type": "string"},
      saved_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      saved_by: {"type": "uuid"},
      settings: {"required": true, "type": "json"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "statutory_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "legal_entity_id"}, {"col": "effective_from"}], "name": "statutory_settings_tenant_id_legal_entity_id_effective_from_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  subscriptions: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      billing_cycle: {"enum": ["monthly", "annual"], "required": true, "type": "string"},
      cancel_at_period_end: {"default": false, "required": true, "type": "bool"},
      cancelled_at: {"type": "timestamp"},
      coupon_cycles_left: {"type": "int"},
      coupon_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"required": true, "type": "string"},
      current_period_end: {"required": true, "type": "date"},
      current_period_start: {"required": true, "type": "date"},
      // A contract with this workspace: { unitPrice, discountPercent, features, endsOn, partner, note } (see dealInput).
      deal: {"type": "json"},
      feature_overrides: {"default": {"json": {}}, "required": true, "type": "json"},
      // Feature flow (17 December 2026): modules and pages the Console locked for this company. The Super Workspace (and
      // HR Workspace) cannot switch a locked one on or off at any level; only the Console changes it.
      feature_locks: {"type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Unpaid past the grace period: the workspace is read-only until it pays.
      locked_at: {"type": "timestamp"},
      // SAMPLEDGE lifted the lock by hand: it is not locked again before this time.
      lock_paused_until: {"type": "timestamp"},
      // Whether the current period has been paid for (false during a trial and for a period not invoiced yet).
      period_paid: {"default": true, "type": "bool"},
      past_due_since: {"type": "timestamp"},
      plan_id: {"required": true, "type": "uuid"},
      provider: {"default": "manual", "enum": ["manual", "stripe", "razorpay"], "required": true, "type": "string"},
      // The saved Stripe customer and card, for automatic renewals.
      provider_customer_ref: {"type": "string"},
      provider_method_ref: {"type": "string"},
      provider_ref: {"type": "string"},
      // A downgrade waiting for the period end: { planKey, seats, billingCycle, currency, requestedAt }.
      scheduled_change: {"type": "json"},
      // During a trial of another plan: what to go back to if it is not bought.
      trial_return: {"type": "json"},
      trial_used_at: {"type": "timestamp"},
      // What a trial started by the Master Samp Console includes, as it was agreed that day: { planId, features, limits }.
      // It counts only while the trial of that plan runs. Added 2 January 2027.
      trial_contents: {"type": "json"},
      seats: {"required": true, "type": "int"},
      status: {"enum": ["trialing", "active", "past_due", "cancelled", "suspended"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      trial_ends_on: {"type": "date"},
      unit_price: {"required": true, "scale": 2, "type": "decimal"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "subscriptions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "subscriptions_tenant_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["plan_id"], "onDelete": "no_action", "ref": "plans", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((seats >= 1))",
      "CHECK ((unit_price >= (0)::numeric))",
      "CHECK ((current_period_end > current_period_start))",
    ],
  },
  support_access_grants: {
    // A workspace answers SAMPLEDGE's requests: it may change only the decision (column grant in PostgreSQL).
    access: "tenant", grants: ["select", "update"],
    tenantColumns: {
      select: ["created_at", "decided_at", "decided_by", "duration_minutes", "expires_at", "id", "platform_admin_id", "reason", "status", "tenant_id"],
      update: ["decided_at", "decided_by", "expires_at", "status"],
    },
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      decided_at: {"type": "timestamp"},
      decided_by: {"type": "uuid"},
      duration_minutes: {"required": true, "type": "int"},
      expires_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      platform_admin_id: {"required": true, "type": "uuid"},
      reason: {"required": true, "type": "string"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "revoked", "expired"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "support_access_grants_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["platform_admin_id"], "onDelete": "no_action", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}], "name": "support_access_tenant"},
    ],
    checks: [
      "CHECK (((duration_minutes >= 15) AND (duration_minutes <= 480)))",
    ],
  },
  support_conversations: {
    // SampCrew Support chat: a private conversation between one Super Workspace (this tenant) and the Console Admin
    // team. Only the tenant's Super Workspace level and Console Admins with support:chat reach it. The Console team
    // reads as a team (console_read_at); Super Workspace members each have a read position in support_reads.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      category: {"default": "question", "enum": ["question", "technical", "account", "billing", "feature", "other"], "required": true, "type": "string"},
      // The Console team's read and received positions (any admin opening or listing it).
      console_delivered_at: {"type": "timestamp"},
      console_read_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The Console Admin who answered last ("handled by").
      handled_by_admin_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // Console triage: the admin it is assigned to, its priority, a ticket it was turned into, and "mark unread".
      assigned_admin_id: {"type": "uuid"},
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "type": "string"},
      help_query_id: {"type": "uuid"},
      last_console_message_at: {"type": "timestamp"},
      last_message: {"type": "json"},
      last_message_at: {"type": "timestamp"},
      last_workspace_message_at: {"type": "timestamp"},
      // Per tenant, from 1, for "Support #12".
      number: {"required": true, "type": "int"},
      resolved_at: {"type": "timestamp"},
      started_by_admin_id: {"type": "uuid"},
      started_by_membership_id: {"type": "uuid"},
      status: {"default": "open", "enum": ["open", "resolved"], "required": true, "type": "string"},
      subject: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // The workspace side's received and read positions (any Super Workspace member), for the Console's ticks.
      workspace_delivered_at: {"type": "timestamp"},
      workspace_read_at: {"type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "support_conversations_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "number"}], "name": "support_conversations_number"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["started_by_membership_id"], "onDelete": "set_null", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "last_message_at", "desc": true}], "name": "support_conversations_by_tenant"},
      {"cols": [{"col": "last_message_at", "desc": true}], "name": "support_conversations_by_activity"},
    ],
    checks: [
      "CHECK ((number >= 1))",
    ],
  },
  support_messages: {
    // Messages of a support conversation. The sender is a Super Workspace member or a Console Admin; their name,
    // level and workspace are kept as they were when sent, so the history stays accountable.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      body: {"required": true, "type": "string"},
      client_id: {"type": "string"},
      conversation_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      sender_admin_id: {"type": "uuid"},
      sender_kind: {"enum": ["member", "console", "system"], "required": true, "type": "string"},
      sender_level: {"enum": ["console", "super", "hr", "employee"], "required": true, "type": "string"},
      sender_membership_id: {"type": "uuid"},
      sender_name: {"required": true, "type": "string"},
      sender_workspace: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "support_messages_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["conversation_id"], "onDelete": "cascade", "ref": "support_conversations", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "conversation_id"}, {"col": "created_at", "desc": true}], "name": "support_messages_by_conversation"},
      {"cols": [{"col": "client_id"}], "name": "support_messages_by_client_id", "where": [{"col": "client_id", "op": "notnull"}]},
    ],
    checks: [],
  },
  support_reads: {
    // How far each Super Workspace member has received and read a support conversation (their unread count).
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      conversation_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_delivered_at: {"type": "timestamp"},
      last_read_at: {"type": "timestamp"},
      membership_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "support_reads_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "conversation_id"}, {"col": "membership_id"}], "name": "support_reads_one_per_person"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["conversation_id"], "onDelete": "cascade", "ref": "support_conversations", "refCols": ["id"]},
      {"cols": ["membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}], "name": "support_reads_by_person"},
    ],
    checks: [],
  },
  survey_invitations: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      employee_id: {"required": true, "type": "uuid"},
      responded: {"default": false, "required": true, "type": "bool"},
      survey_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "survey_id"}, {"col": "employee_id"}], "name": "survey_invitations_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "survey_id"], "onDelete": "cascade", "ref": "surveys", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [],
  },
  survey_responses: {
    access: "tenant", grants: ["insert", "select"], triggers: ["survey_responses_anonymous"],
    columns: {
      answers: {"required": true, "type": "json"},
      department_id: {"type": "uuid"},
      employee_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"type": "uuid"},
      submitted_on: {"default": {"fn": "today"}, "required": true, "type": "date"},
      survey_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "survey_responses_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "survey_id"], "onDelete": "cascade", "ref": "surveys", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "survey_id"}], "name": "survey_responses_survey"},
    ],
    checks: [
      "CHECK ((jsonb_typeof(answers) = 'object'::text))",
    ],
  },
  surveys: {
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      anonymous: {"default": true, "required": true, "type": "bool"},
      closed_at: {"type": "timestamp"},
      closes_on: {"type": "date"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      department_id: {"type": "uuid"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      legal_entity_id: {"type": "uuid"},
      min_responses: {"default": 5, "required": true, "type": "int"},
      opened_at: {"type": "timestamp"},
      questions: {"required": true, "type": "json"},
      status: {"default": "draft", "enum": ["draft", "open", "closed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "surveys_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "surveys_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "legal_entity_id"], "onDelete": "no_action", "ref": "legal_entities", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "department_id"], "onDelete": "no_action", "ref": "departments", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(title) >= 3) AND (length(title) <= 160)))",
      "CHECK ((length(description) <= 2000))",
      "CHECK (((min_responses >= 3) AND (min_responses <= 50)))",
      "CHECK ((jsonb_typeof(questions) = 'array'::text))",
    ],
  },
  tenant_access_controls: {
    access: "tenant", grants: ["select"],
    columns: {
      device_vendors_disabled: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Console: delete areas (contracts delete-permissions.ts) the company may not delete in, at any level.
      delete_areas_off: {"default": {"json": []}, "required": true, "type": "string[]"},
      disabled_permissions: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Console: modules the company holds but may not pass down to its HR Workspaces (kept at company level).
      non_delegable_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Console: whether the Super Workspace may add employees straight into the central group.
      super_may_create_employees: {"default": true, "required": true, "type": "bool"},
      mobile_app_enabled: {"default": true, "required": true, "type": "bool"},
      mobile_off_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
      web_off_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      web_portal_enabled: {"default": true, "required": true, "type": "bool"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}], "name": "tenant_access_controls_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["updated_by_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  tenants: {
    // A workspace reads its own row and updates its settings (column grants in PostgreSQL; see TenancyService).
    access: "tenant_self", grants: ["select", "update"],
    tenantColumns: {
      select: ["brand_color", "company_locked_at", "company_size", "contact_email", "contact_phone", "country_code", "created_at", "currency", "id", "industry", "is_demo", "locale", "name", "region", "registration_ip", "require_mfa", "session_idle_minutes", "setup_completed_at", "setup_step", "slug", "status", "timezone", "website"],
      update: ["brand_color", "company_locked_at", "company_size", "contact_email", "contact_phone", "currency", "industry", "locale", "name", "registration_ip", "require_mfa", "session_idle_minutes", "setup_completed_at", "setup_step", "timezone", "website"],
    }, touch: true,
    columns: {
      brand_color: {"type": "string"},
      // The client company this Super Workspace belongs to (companies). Console only; a workspace never reads it.
      company_id: {"type": "uuid"},
      // When the registered company information was locked (company setup finished, issue #86): from then on a field
      // that holds a value changes only from the Console.
      company_locked_at: {"type": "timestamp"},
      company_size: {"enum": ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"], "type": "string"},
      contact_email: {"type": "citext"},
      contact_phone: {"type": "string"},
      country_code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      currency: {"default": "USD", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      industry: {"enum": ["it_services", "manufacturing", "retail", "healthcare", "staffing", "financial_services", "education", "logistics", "hospitality", "construction", "other"], "type": "string"},
      is_demo: {"default": false, "required": true, "type": "bool"},
      locale: {"default": "en", "required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      region: {"default": "in", "enum": ["in", "eu", "us", "uk", "me", "sg", "au"], "required": true, "type": "string"},
      // The IP address the company registered from (sign-up or the Console's new company), recorded once, shown locked.
      registration_ip: {"type": "string"},
      require_mfa: {"default": false, "required": true, "type": "bool"},
      // Automatic sign-out after this many minutes of inactivity, for everyone (issue #89); null: off. Super Workspace only.
      session_idle_minutes: {"type": "int"},
      setup_completed_at: {"type": "timestamp"},
      setup_step: {"default": 0, "required": true, "type": "int"},
      slug: {"required": true, "type": "citext"},
      status: {"default": "active", "enum": ["active", "suspended", "closed"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      timezone: {"default": "UTC", "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      website: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "tenants_pkey", "primary": true},
      {"cols": [{"col": "slug"}], "name": "tenants_slug_key"},
    ],
    fks: [
      {"cols": ["company_id"], "onDelete": "set_null", "ref": "companies", "refCols": ["id"]},
    ],
    indexes: [
      {"name": "tenants_by_company", "cols": [{"col": "company_id"}]},
    ],
    checks: [
      "CHECK (((slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'::citext) AND ((length((slug)::text) >= 3) AND (length((slug)::text) <= 40))))",
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
      "CHECK ((brand_color ~ '^#[0-9a-fA-F]{6}$'::text))",
      "CHECK (((website IS NULL) OR ((website ~ '^https?://'::text) AND (length(website) <= 200))))",
      "CHECK (((contact_email IS NULL) OR (POSITION(('@'::text) IN (contact_email)) > 1)))",
      "CHECK (((contact_phone IS NULL) OR (length(contact_phone) <= 30)))",
      "CHECK (((setup_step >= 0) AND (setup_step <= 10)))",
    ],
  },
  usage_records: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      metric: {"enum": ["ai_credits", "storage_bytes", "api_calls", "active_employees", "sms", "whatsapp"], "required": true, "type": "string"},
      occurred_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      quantity: {"required": true, "scale": 4, "type": "decimal"},
      source: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "usage_records_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "metric"}, {"col": "occurred_at", "desc": true}], "name": "usage_records_tenant"},
    ],
    checks: [],
  },
  users: {
    // Reached from a workspace only through TenantTx.users(), which limits it to members and hides secrets.
    access: "users", grants: ["select"],
    tenantColumns: { select: ["created_at", "email", "full_name", "id", "last_login_at", "mfa_enabled", "status", "two_step_login"], update: [] }, touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email: {"required": true, "type": "citext"},
      email_verified_at: {"type": "timestamp"},
      failed_login_count: {"default": 0, "required": true, "type": "int"},
      full_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_login_at: {"type": "timestamp"},
      locked_until: {"type": "timestamp"},
      mfa_enabled: {"default": false, "required": true, "type": "bool"},
      mfa_secret_enc: {"type": "string"},
      // Two-step sign-in the person turned on in Settings > Security (optional, off by default; added by 0660).
      two_step_login: {"default": false, "type": "bool"},
      must_change_password: {"default": false, "required": true, "type": "bool"},
      password_hash: {"type": "string"},
      status: {"default": "active", "enum": ["active", "locked", "disabled"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "users_pkey", "primary": true},
      {"cols": [{"col": "email"}], "name": "users_email_key"},
    ],
    fks: [],
    indexes: [],
    checks: [
      "CHECK ((POSITION(('@'::text) IN (email)) > 1))",
      "CHECK (((length(full_name) >= 1) AND (length(full_name) <= 160)))",
    ],
  },
  webhook_attempts: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      attempt: {"required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      delivery_id: {"required": true, "type": "uuid"},
      duration_ms: {"required": true, "type": "int"},
      error: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      ok: {"required": true, "type": "bool"},
      response: {"type": "string"},
      status_code: {"type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "webhook_attempts_pkey", "primary": true},
      {"cols": [{"col": "delivery_id"}, {"col": "attempt"}], "name": "webhook_attempts_delivery_id_attempt_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "delivery_id"], "onDelete": "cascade", "ref": "webhook_deliveries", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((attempt > 0))",
      "CHECK ((length(error) <= 1000))",
      "CHECK ((length(response) <= 2000))",
    ],
  },
  webhook_deliveries: {
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      attempts: {"default": 0, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      delivered_at: {"type": "timestamp"},
      endpoint_id: {"required": true, "type": "uuid"},
      event_id: {"required": true, "type": "uuid"},
      event_type: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_duration_ms: {"type": "int"},
      last_error: {"type": "string"},
      last_response: {"type": "string"},
      last_status_code: {"type": "int"},
      locked_until: {"type": "timestamp"},
      next_attempt_at: {"default": {"fn": "now"}, "type": "timestamp"},
      payload: {"required": true, "type": "json"},
      status: {"default": "pending", "enum": ["pending", "sending", "succeeded", "failed"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "webhook_deliveries_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "webhook_deliveries_tenant_id_id_key"},
      {"cols": [{"col": "endpoint_id"}, {"col": "event_id"}], "name": "webhook_deliveries_endpoint_id_event_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "endpoint_id"], "onDelete": "cascade", "ref": "webhook_endpoints", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "next_attempt_at"}], "name": "webhook_deliveries_due", "where": [{"col": "status", "op": "in", "value": ["pending", "sending"]}]},
      {"cols": [{"col": "endpoint_id"}, {"col": "created_at", "desc": true}], "name": "webhook_deliveries_endpoint"},
    ],
    checks: [
      "CHECK ((length(last_error) <= 1000))",
      "CHECK ((length(last_response) <= 2000))",
    ],
  },
  webhook_endpoints: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      consecutive_failures: {"default": 0, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      events: {"required": true, "type": "string[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      secret_enc: {"required": true, "type": "string"},
      status: {"default": "active", "enum": ["active", "paused", "disabled"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      url: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "webhook_endpoints_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "webhook_endpoints_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK (((length(name) >= 3) AND (length(name) <= 80)))",
      "CHECK (((length(url) <= 2000) AND (url ~ '^https?://'::text)))",
      "CHECK (((cardinality(events) >= 1) AND (cardinality(events) <= 50)))",
      "CHECK ((length(status_reason) <= 500))",
    ],
  },
  workflow_runs: {
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      approval_request_id: {"type": "uuid"},
      attempt: {"default": 0, "required": true, "type": "int"},
      context: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      error: {"type": "string"},
      event_id: {"type": "uuid"},
      finished_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      mode: {"enum": ["live", "test"], "required": true, "type": "string"},
      outcome: {"type": "string"},
      started_by_membership_id: {"type": "uuid"},
      status: {"default": "running", "enum": ["running", "waiting", "succeeded", "stopped", "failed", "cancelled"], "required": true, "type": "string"},
      step_index: {"default": 0, "required": true, "type": "int"},
      subject_employee_id: {"type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      version_id: {"required": true, "type": "uuid"},
      wake_at: {"type": "timestamp"},
      workflow_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "workflow_runs_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "workflow_runs_tenant_id_id_key"},
      {"cols": [{"col": "workflow_id"}, {"col": "event_id"}], "name": "workflow_runs_workflow_id_event_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "workflow_id"], "onDelete": "cascade", "ref": "workflows", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "version_id"], "onDelete": "no_action", "ref": "workflow_versions", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "subject_employee_id"], "onDelete": "no_action", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "approval_request_id"], "onDelete": "no_action", "ref": "approval_requests", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "started_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "wake_at"}], "name": "workflow_runs_due", "where": [{"col": "status", "op": "in", "value": ["running", "waiting"]}]},
      {"cols": [{"col": "tenant_id"}, {"col": "workflow_id"}, {"col": "created_at", "desc": true}], "name": "workflow_runs_workflow"},
    ],
    checks: [
      "CHECK ((length(outcome) <= 500))",
      "CHECK ((length(error) <= 2000))",
    ],
  },
  workflow_step_runs: {
    access: "tenant", grants: ["insert", "select"],
    columns: {
      attempt: {"default": 1, "required": true, "type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      detail: {"default": "", "required": true, "type": "string"},
      error: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      run_id: {"required": true, "type": "uuid"},
      status: {"enum": ["succeeded", "stopped", "failed", "waiting", "simulated"], "required": true, "type": "string"},
      step_id: {"required": true, "type": "string"},
      step_index: {"required": true, "type": "int"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "workflow_step_runs_pkey", "primary": true},
      {"cols": [{"col": "run_id"}, {"col": "step_index"}, {"col": "attempt"}, {"col": "status"}], "name": "workflow_step_runs_run_id_step_index_attempt_status_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "run_id"], "onDelete": "cascade", "ref": "workflow_runs", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "run_id"}, {"col": "created_at"}], "name": "workflow_step_runs_run"},
    ],
    checks: [
      "CHECK ((length(detail) <= 2000))",
      "CHECK ((length(error) <= 2000))",
    ],
  },
  workflow_versions: {
    access: "tenant", grants: ["insert", "select", "update"], triggers: ["workflow_versions_guard"],
    columns: {
      ai_interaction_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"required": true, "type": "uuid"},
      definition: {"required": true, "type": "json"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      tested_at: {"type": "timestamp"},
      version: {"required": true, "type": "int"},
      workflow_id: {"required": true, "type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "workflow_versions_tenant_id_id_key"},
      {"cols": [{"col": "workflow_id"}, {"col": "version"}], "name": "workflow_versions_workflow_id_version_key"},
      {"cols": [{"col": "id"}], "name": "workflow_versions_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "workflow_id"], "onDelete": "cascade", "ref": "workflows", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "created_by_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "ai_interaction_id"], "onDelete": "no_action", "ref": "ai_interactions", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [],
    checks: [
      "CHECK ((version > 0))",
    ],
  },
  workflows: {
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      active_version_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      owner_membership_id: {"required": true, "type": "uuid"},
      status: {"default": "draft", "enum": ["draft", "active", "paused", "archived"], "required": true, "type": "string"},
      status_reason: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      trigger_event: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "workflows_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "workflows_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "owner_membership_id"], "onDelete": "no_action", "ref": "memberships", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "active_version_id"], "onDelete": "no_action", "ref": "workflow_versions", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "trigger_event"}], "name": "workflows_trigger", "where": [{"col": "status", "op": "eq", "value": "active"}]},
    ],
    checks: [
      "CHECK (((length(name) >= 3) AND (length(name) <= 120)))",
      "CHECK ((length(description) <= 1000))",
      "CHECK ((length(status_reason) <= 500))",
    ],
  },
  workforce_scenarios: {
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      assumptions: {"default": {"json": {}}, "required": true, "type": "json"},
      changes: {"required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      notes: {"default": "", "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "workforce_scenarios_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "updated_at", "desc": true}], "name": "workforce_scenarios_tenant"},
    ],
    checks: [
      "CHECK (((length(name) >= 2) AND (length(name) <= 80)))",
      "CHECK ((length(notes) <= 2000))",
      "CHECK ((jsonb_typeof(changes) = 'array'::text))",
      "CHECK ((jsonb_typeof(assumptions) = 'object'::text))",
    ],
  },
  workspace_modules: {
    // Modules the workspace's own administrators switched off (HR Workspace Admin > Modules), within what the plan includes. One document, key "workspace".
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      disabled_features: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Switched off by the Super Workspace for everyone at Employee Workspace level (HR Workspace cannot switch them on).
      employee_level_off: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Switched off for Employee Workspace in the central group by company-wide HR Workspace people.
      employee_level_off_by_hr: {"default": {"json": []}, "required": true, "type": "string[]"},
      // Switched off by the Super Workspace for everyone at HR Workspace level.
      hr_level_off: {"default": {"json": []}, "required": true, "type": "string[]"},
      // The predefined Employee Workspace set (EMPLOYEE_SECTIONS keys) every new and existing employee gets; null means
      // SampCrew's own set (30 November 2026). Set by the Super Workspace only.
      employee_default_sections: {"type": "string[]"},
      employee_defaults_by_membership_id: {"type": "uuid"},
      employee_defaults_at: {"type": "timestamp"},
      // Menu management (issue #102): tabs (web addresses) opened to every Employee Workspace beyond its sections, and
      // HR Workspace tabs switched off for every HR Workspace. Set by the Super Workspace only.
      employee_menu_extra: {"type": "string[]"},
      // Section tabs kept out of the Employee Workspace menu (null: SampCrew's default list).
      employee_menu_hidden: {"type": "string[]"},
      hr_menu_off: {"type": "string[]"},
      menu_by_membership_id: {"type": "uuid"},
      menu_at: {"type": "timestamp"},
      // Dashboard design (1 December 2026): the HR Workspace and Employee Workspace dashboard cards removed, renamed or
      // coloured for the whole company, { hr: { <card>: { hidden, label, color } }, employee: {...} }. Null: SampCrew's own.
      dashboard_design: {"type": "json"},
      dashboard_design_by_membership_id: {"type": "uuid"},
      dashboard_design_at: {"type": "timestamp"},
      // Feature flow (17 December 2026): the company's own names for menu tabs, { "<web address>": "<label>" }. Only the
      // Super Workspace sets them; they change its own company's menus (web and phone), never another company's.
      menu_labels: {"type": "json"},
      menu_labels_by_membership_id: {"type": "uuid"},
      menu_labels_at: {"type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"default": "workspace", "enum": ["workspace"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "workspace_modules_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "workspace_modules_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "workspace_modules_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
    ],
    checks: [
    ],
  },
  custom_fields: {
    // HR's own fields on a module's forms (packages/contracts/src/custom-fields.ts). Never deleted while it holds values: archived instead.
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      config: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      default_value: {"type": "json"},
      edit_roles: {"default": {"json": []}, "required": true, "type": "string[]"},
      employee_editable: {"default": false, "required": true, "type": "bool"},
      enabled: {"default": true, "required": true, "type": "bool"},
      entity: {"enum": ["employee", "asset", "bgv_case", "candidate", "leave_request", "client"], "required": true, "type": "string"},
      help_text: {"type": "string"},
      // Offered as a target when importing a spreadsheet (data import).
      importable: {"default": true, "required": true, "type": "bool"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      label: {"required": true, "type": "string"},
      options: {"default": {"json": []}, "required": true, "type": "json"},
      position: {"default": 0, "required": true, "type": "int"},
      required: {"default": false, "required": true, "type": "bool"},
      // Found by the search box of the record's list.
      searchable: {"default": false, "required": true, "type": "bool"},
      section: {"type": "string"},
      // Employee fields (issue #147): asked on Add Employee and in the import template. false: filled in on the profile only; missing: true.
      show_on_add: {"type": "bool"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"enum": ["short_text", "long_text", "number", "date", "datetime", "dropdown", "multi_select", "radio", "checkbox", "email", "phone", "file", "currency", "url", "decimal", "searchable_dropdown", "yes_no"], "required": true, "type": "string"},
      // Candidate CRM fields made by one HR Workspace are its own (used only on its candidates); null: company-wide.
      hr_workspace_id: {"type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
      view_roles: {"default": {"json": []}, "required": true, "type": "string[]"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "custom_fields_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "custom_fields_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "entity"}, {"col": "hr_workspace_id", "nullEqual": true}, {"col": "key"}], "name": "custom_fields_entity_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"name": "custom_fields_entity_position", "cols": [{"col": "tenant_id"}, {"col": "entity"}, {"col": "position"}]},
    ],
    checks: [
      "CHECK (((length(label) >= 1) AND (length(label) <= 120)))",
    ],
  },
  custom_field_values: {
    // The value of one custom field on one record (an employee, asset, verification case ...). Values outlive their field's archiving and type changes.
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      entity: {"required": true, "type": "string"},
      field_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      record_id: {"required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_membership_id: {"type": "uuid"},
      value: {"type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "custom_field_values_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "custom_field_values_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "field_id"}, {"col": "record_id"}], "name": "custom_field_values_one"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "field_id"], "onDelete": "restrict", "ref": "custom_fields", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "custom_field_values_record", "cols": [{"col": "tenant_id"}, {"col": "entity"}, {"col": "record_id"}]},
    ],
    checks: [
    ],
  },
  custom_field_files: {
    // Files uploaded into custom fields of the file type. The value holds the file id.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      content_type: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      field_id: {"required": true, "type": "uuid"},
      file_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      record_id: {"required": true, "type": "uuid"},
      sha256: {"required": true, "type": "string"},
      size_bytes: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      uploaded_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "custom_field_files_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "custom_field_files_tenant_id_id_key"},
      {"cols": [{"col": "storage_key"}], "name": "custom_field_files_storage_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "field_id"], "onDelete": "restrict", "ref": "custom_fields", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
    ],
    checks: [
    ],
  },
  bgv_agencies: {
    // External background verification agencies the workspace works with.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      active: {"default": true, "required": true, "type": "bool"},
      address: {"type": "string"},
      contact_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      email: {"required": true, "type": "citext"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      notes: {"type": "string"},
      phone: {"type": "string"},
      services: {"default": {"json": []}, "required": true, "type": "string[]"},
      tenant_id: {"required": true, "type": "uuid"},
      turnaround_days: {"type": "int"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      website: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bgv_agencies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bgv_agencies_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "bgv_agencies_name"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
    ],
    checks: [
    ],
  },
  bgv_cases: {
    // One background verification of an employee: done internally by HR or by an agency. status is the overall (final) result.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      agency_id: {"type": "uuid"},
      agency_reference: {"type": "string"},
      assignee_membership_id: {"type": "uuid"},
      cancelled_reason: {"type": "string"},
      completed_on: {"type": "date"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      decided_at: {"type": "timestamp"},
      decided_by_membership_id: {"type": "uuid"},
      decision_remarks: {"type": "string"},
      due_date: {"type": "date"},
      employee_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      method: {"enum": ["internal", "external"], "required": true, "type": "string"},
      notes: {"type": "string"},
      reference: {"required": true, "type": "string"},
      sent_to_agency_at: {"type": "timestamp"},
      status: {"default": "pending", "enum": ["pending", "in_progress", "verified", "failed", "on_hold", "cancelled"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bgv_cases_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bgv_cases_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "reference"}], "name": "bgv_cases_reference"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "agency_id"], "onDelete": "restrict", "ref": "bgv_agencies", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "bgv_cases_employee", "cols": [{"col": "tenant_id"}, {"col": "employee_id"}]},
      {"name": "bgv_cases_status", "cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at", "desc": true}]},
    ],
    checks: [
    ],
  },
  bgv_checks: {
    // One check in a case (identity, address, education, employment, reference, document). details hold what is being verified; identifiers are encrypted.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      agency_feedback: {"type": "string"},
      case_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      details: {"default": {"json": {}}, "required": true, "type": "json"},
      document_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      position: {"default": 0, "required": true, "type": "int"},
      remarks: {"type": "string"},
      // Identifiers (document, roll and ID numbers) encrypted with the field key ring; details keep them masked.
      secret_details: {"default": {"json": {}}, "required": true, "type": "json"},
      status: {"default": "pending", "enum": ["pending", "in_progress", "verified", "failed", "on_hold"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      type: {"enum": ["identity", "address", "education", "employment", "reference", "document"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      verified_at: {"type": "timestamp"},
      verified_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bgv_checks_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bgv_checks_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "case_id"], "onDelete": "cascade", "ref": "bgv_cases", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "bgv_checks_case", "cols": [{"col": "tenant_id"}, {"col": "case_id"}, {"col": "position"}]},
    ],
    checks: [
    ],
  },
  bgv_files: {
    // Supporting documents and agency reports of a case. shared files can be read by the agency through its link.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      case_id: {"required": true, "type": "uuid"},
      check_id: {"type": "uuid"},
      content_type: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      file_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"enum": ["supporting", "agency_report"], "required": true, "type": "string"},
      removed_at: {"type": "timestamp"},
      sha256: {"required": true, "type": "string"},
      shared_with_agency: {"default": false, "required": true, "type": "bool"},
      size_bytes: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      uploaded_by_agency: {"type": "string"},
      uploaded_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bgv_files_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bgv_files_tenant_id_id_key"},
      {"cols": [{"col": "storage_key"}], "name": "bgv_files_storage_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "case_id"], "onDelete": "cascade", "ref": "bgv_cases", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "check_id"], "onDelete": "set_null", "ref": "bgv_checks", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "bgv_files_case", "cols": [{"col": "tenant_id"}, {"col": "case_id"}]},
    ],
    checks: [
    ],
  },
  bgv_events: {
    // The history of a case: every status change, finding, file and share, in order (the audit trail keeps the same, hash-chained).
    access: "tenant", grants: ["insert", "select"],
    columns: {
      action: {"required": true, "type": "string"},
      actor_label: {"type": "string"},
      actor_membership_id: {"type": "uuid"},
      case_id: {"required": true, "type": "uuid"},
      check_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      from_status: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      note: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_status: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bgv_events_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bgv_events_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "case_id"], "onDelete": "cascade", "ref": "bgv_cases", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "bgv_events_case", "cols": [{"col": "tenant_id"}, {"col": "case_id"}, {"col": "created_at"}]},
    ],
    checks: [
    ],
  },
  bgv_agency_links: {
    // Private links an agency uses to read the shared documents of one case and send its findings. Only the SHA-256 of the token is stored.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      agency_id: {"required": true, "type": "uuid"},
      case_id: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      expires_at: {"required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      last_used_at: {"type": "timestamp"},
      revoked_at: {"type": "timestamp"},
      submitted_at: {"type": "timestamp"},
      tenant_id: {"required": true, "type": "uuid"},
      token_hash: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "bgv_agency_links_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "bgv_agency_links_tenant_id_id_key"},
      {"cols": [{"col": "token_hash"}], "name": "bgv_agency_links_token"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "case_id"], "onDelete": "cascade", "ref": "bgv_cases", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "agency_id"], "onDelete": "cascade", "ref": "bgv_agencies", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "bgv_agency_links_case", "cols": [{"col": "tenant_id"}, {"col": "case_id"}]},
    ],
    checks: [
    ],
  },
  asset_categories: {
    // Kinds of company asset (laptops, SIM cards, ID cards ...). The defaults are added on first use; HR adds its own.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      code: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      description: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_default: {"default": false, "required": true, "type": "bool"},
      name: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "asset_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "asset_categories_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "asset_categories_code"},
      {"cols": [{"col": "tenant_id"}, {"col": "name", "fold": "lower"}], "name": "asset_categories_name"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
    ],
    checks: [
      "CHECK ((code ~ '^[A-Z0-9]{2,8}$'::text))",
    ],
  },
  assets: {
    // The asset register. status follows the asset's life; the open assignment says who holds it.
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      asset_code: {"required": true, "type": "citext"},
      brand: {"type": "string"},
      category_id: {"required": true, "type": "uuid"},
      condition: {"default": "new", "enum": ["new", "good", "fair", "poor", "damaged"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      currency: {"type": "string"},
      current_assignment_id: {"type": "uuid"},
      description: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      location: {"type": "string"},
      model: {"type": "string"},
      name: {"required": true, "type": "string"},
      purchase_date: {"type": "date"},
      purchase_price: {"scale": 2, "type": "decimal"},
      remarks: {"type": "string"},
      serial_number: {"type": "string"},
      status: {"default": "available", "enum": ["available", "assigned", "under_maintenance", "damaged", "lost", "retired"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      vendor: {"type": "string"},
      warranty_expiry: {"type": "date"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "assets_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "assets_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "asset_code", "fold": "lower"}], "name": "assets_code"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "category_id"], "onDelete": "restrict", "ref": "asset_categories", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "assets_status", "cols": [{"col": "tenant_id"}, {"col": "status"}]},
      {"name": "assets_category", "cols": [{"col": "tenant_id"}, {"col": "category_id"}]},
      {"name": "assets_serial", "cols": [{"col": "tenant_id"}, {"col": "serial_number"}]},
    ],
    checks: [
    ],
  },
  asset_assignments: {
    // An asset held by an employee, from assignment to return, with the employee's digital acknowledgement.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      acknowledged_at: {"type": "timestamp"},
      acknowledged_comment: {"type": "string"},
      acknowledged_ip: {"type": "string"},
      acknowledged_name: {"type": "string"},
      acknowledged_text: {"type": "string"},
      acknowledged_text_sha256: {"type": "string"},
      acknowledged_user_agent: {"type": "string"},
      asset_id: {"required": true, "type": "uuid"},
      assigned_by_membership_id: {"type": "uuid"},
      assigned_on: {"required": true, "type": "date"},
      condition_at_assignment: {"enum": ["new", "good", "fair", "poor", "damaged"], "required": true, "type": "string"},
      condition_at_return: {"enum": ["new", "good", "fair", "poor", "damaged"], "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      department_id: {"type": "uuid"},
      department_name: {"type": "string"},
      designation_name: {"type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      expected_return_on: {"type": "date"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      notes: {"type": "string"},
      received_by_membership_id: {"type": "uuid"},
      requires_acknowledgement: {"default": true, "required": true, "type": "bool"},
      return_notes: {"type": "string"},
      returned_on: {"type": "date"},
      status: {"default": "active", "enum": ["active", "returned"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "asset_assignments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "asset_assignments_tenant_id_id_key"},
      {"cols": [{"col": "tenant_id"}, {"col": "asset_id"}], "name": "asset_assignments_one_open", "where": [{"col": "status", "op": "eq", "value": "active"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "asset_id"], "onDelete": "cascade", "ref": "assets", "refCols": ["tenant_id", "id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "asset_assignments_employee", "cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "status"}]},
      {"name": "asset_assignments_asset", "cols": [{"col": "tenant_id"}, {"col": "asset_id"}, {"col": "assigned_on", "desc": true}]},
    ],
    checks: [
    ],
  },
  asset_events: {
    // Each asset's history: registered, changed, assigned, acknowledged, returned, maintenance, written off, retired.
    access: "tenant", grants: ["insert", "select", "delete"],
    columns: {
      actor_membership_id: {"type": "uuid"},
      asset_id: {"required": true, "type": "uuid"},
      assignment_id: {"type": "uuid"},
      cost: {"scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      from_status: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      note: {"type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      to_status: {"type": "string"},
      vendor: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "asset_events_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "asset_events_tenant_id_id_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "asset_id"], "onDelete": "cascade", "ref": "assets", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "asset_events_asset", "cols": [{"col": "tenant_id"}, {"col": "asset_id"}, {"col": "created_at"}]},
      {"name": "asset_events_kind", "cols": [{"col": "tenant_id"}, {"col": "kind"}, {"col": "created_at"}]},
    ],
    checks: [
    ],
  },
  asset_files: {
    // Supporting documents of an asset (invoice, warranty card, photos).
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      asset_id: {"required": true, "type": "uuid"},
      content_type: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      file_name: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      removed_at: {"type": "timestamp"},
      sha256: {"required": true, "type": "string"},
      size_bytes: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      uploaded_by_membership_id: {"type": "uuid"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "asset_files_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "id"}], "name": "asset_files_tenant_id_id_key"},
      {"cols": [{"col": "storage_key"}], "name": "asset_files_storage_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "asset_id"], "onDelete": "cascade", "ref": "assets", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"name": "asset_files_asset", "cols": [{"col": "tenant_id"}, {"col": "asset_id"}]},
    ],
    checks: [
    ],
  },
  platform_roles: {
    // Console roles: the six built-in ones (is_system, synced from contracts CONSOLE_SYSTEM_ROLES) and custom roles
    // made in Console > Security > Roles. platform_admins.role holds the key. Archived roles are kept for the trail.
    access: "platform", grants: [], touch: true,
    columns: {
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      // When a Console admin last changed a built-in role; the catalogue sync then leaves its permissions alone.
      customised_at: {"type": "timestamp"},
      description: {"default": "", "required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      is_system: {"default": false, "required": true, "type": "bool"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      permissions: {"default": {"json": []}, "required": true, "type": "string[]"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_roles_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "platform_roles_key"},
    ],
    fks: [],
    indexes: [],
    checks: [
      "CHECK ((key ~ '^[a-z][a-z0-9_]{1,39}$'::text))",
      "CHECK (((length(name) >= 1) AND (length(name) <= 60)))",
    ],
  },
  companies: {
    // A client company: the profile SAMPLEDGE keeps about a customer (legal name, address, contacts, account
    // manager, logo) and the Super Workspaces it owns (tenants.company_id). Managed in the Console only; a workspace's
    // own settings (tenants) stay the workspace's. field_sources records which fields came from a company-data
    // integration and when, so nothing is shown as fact without its source.
    access: "platform", grants: [], touch: true,
    columns: {
      account_manager_admin_id: {"type": "uuid"},
      address: {"type": "json"},
      archived_at: {"type": "timestamp"},
      company_size: {"enum": ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"], "type": "string"},
      country_code: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_admin_id: {"type": "uuid"},
      description: {"type": "string"},
      email: {"type": "citext"},
      field_sources: {"default": {"json": {}}, "required": true, "type": "json"},
      founded_year: {"type": "int"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      industry: {"enum": ["it_services", "manufacturing", "retail", "healthcare", "staffing", "financial_services", "education", "logistics", "hospitality", "construction", "other"], "type": "string"},
      is_demo: {"default": false, "required": true, "type": "bool"},
      legal_name: {"type": "string"},
      linkedin: {"type": "string"},
      logo_url: {"type": "string"},
      name: {"required": true, "type": "string"},
      phone: {"type": "string"},
      primary_contact: {"type": "json"},
      tags: {"default": {"json": []}, "required": true, "type": "string[]"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      website: {"type": "string"},
      whatsapp: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "companies_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["account_manager_admin_id"], "onDelete": "set_null", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [
      {"name": "companies_by_name", "cols": [{"col": "name"}]},
      {"name": "companies_by_created", "cols": [{"col": "created_at", "desc": true}]},
    ],
    checks: [
      "CHECK (((length(name) >= 1) AND (length(name) <= 160)))",
      "CHECK (((website IS NULL) OR ((website ~ '^https?://'::text) AND (length(website) <= 200))))",
      "CHECK (((linkedin IS NULL) OR ((linkedin ~ '^https?://'::text) AND (length(linkedin) <= 200))))",
      "CHECK (((logo_url IS NULL) OR ((logo_url ~ '^https://'::text) AND (length(logo_url) <= 500))))",
      "CHECK (((founded_year IS NULL) OR ((founded_year >= 1800) AND (founded_year <= 2100))))",
    ],
  },
  platform_notifications: {
    // Console notifications: one row per event (new company, payment failed, support message...). Who sees one is
    // worked out from its category's permission (contracts CONSOLE_NOTIFICATION_CAP); reads are per admin in
    // platform_notification_reads. dedupe_key stops the same event being notified twice (renewal reminders).
    access: "platform", grants: [],
    columns: {
      body: {"type": "string"},
      category: {"enum": ["clients", "workspaces", "users", "subscriptions", "payments", "support", "security", "system", "admin"], "required": true, "type": "string"},
      company_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      dedupe_key: {"type": "string"},
      entity_id: {"type": "string"},
      entity_type: {"type": "string"},
      href: {"type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      priority: {"default": "normal", "enum": ["low", "normal", "high", "urgent"], "required": true, "type": "string"},
      tenant_id: {"type": "uuid"},
      title: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_notifications_pkey", "primary": true},
      {"cols": [{"col": "dedupe_key"}], "name": "platform_notifications_dedupe", "where": [{"col": "dedupe_key", "op": "notnull"}]},
    ],
    fks: [],
    indexes: [
      {"name": "platform_notifications_recent", "cols": [{"col": "created_at", "desc": true}]},
      {"name": "platform_notifications_by_category", "cols": [{"col": "category"}, {"col": "created_at", "desc": true}]},
    ],
    checks: [],
  },
  platform_notification_reads: {
    // Which Console notifications an admin has read (one row each; "Mark all as read" moves
    // platform_admins.notifications_read_before instead of writing a row per notification).
    access: "platform", grants: [],
    columns: {
      admin_id: {"required": true, "type": "uuid"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      notification_id: {"required": true, "type": "uuid"},
      read_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_notification_reads_pkey", "primary": true},
      {"cols": [{"col": "admin_id"}, {"col": "notification_id"}], "name": "platform_notification_reads_once"},
    ],
    fks: [
      {"cols": ["admin_id"], "onDelete": "cascade", "ref": "platform_admins", "refCols": ["id"]},
      {"cols": ["notification_id"], "onDelete": "cascade", "ref": "platform_notifications", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  platform_settings: {
    // Console global settings, one row per section (contracts consoleSettingsInput). Read by the API where each one
    // applies (trial length, session length, lockout, renewal notices...).
    access: "platform", grants: [], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      // The secret that belongs to the section, encrypted: the client secret of the Sampledge account.
      secret_enc: {"type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_by_admin_id: {"type": "uuid"},
      value: {"default": {"json": {}}, "required": true, "type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_settings_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "platform_settings_key"},
    ],
    fks: [],
    indexes: [],
    checks: [],
  },
  website_enquiries: {
    // Contact form messages from the public SampCrew website (2 January 2027), worked through by the SampCrew team in
    // Console > Website > Enquiries. No company owns them. "page" and "utm" record where the visitor came from.
    access: "platform", grants: [], touch: true,
    columns: {
      company: {"required": true, "type": "string"},
      company_size: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      email: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      message: {"default": "", "required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      note: {"default": "", "required": true, "type": "string"},
      page: {"default": "", "required": true, "type": "string"},
      phone: {"default": "", "required": true, "type": "string"},
      status: {"default": "new", "enum": ["new", "contacted", "qualified", "closed", "spam"], "required": true, "type": "string"},
      topic: {"enum": ["demo", "pricing", "partnership", "support", "other"], "required": true, "type": "string"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      utm: {"default": {"json": {}}, "required": true, "type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "website_enquiries_pkey", "primary": true},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "created_at", "desc": true}], "name": "website_enquiries_created"},
      {"cols": [{"col": "status"}, {"col": "created_at", "desc": true}], "name": "website_enquiries_status"},
      {"cols": [{"col": "email"}, {"col": "created_at", "desc": true}], "name": "website_enquiries_email"},
    ],
    checks: [],
  },
  master_command_results: {
    // What each change from the Master Samp Console did, by the command's id. Written in the transaction that makes the
    // change, so a command that is sent again is answered from here and never made twice. Added 2 January 2027.
    access: "platform", grants: [],
    columns: {
      command_id: {"required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // One run of the command, so that the later parts of the same run know their own entry.
      nonce: {"required": true, "type": "string"},
      result: {"type": "json"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "master_command_results_pkey", "primary": true},
      {"cols": [{"col": "command_id"}], "name": "master_command_results_command_id"},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "created_at"}], "name": "master_command_results_created"},
    ],
    checks: [],
  },
  master_launch_codes: {
    // One-use codes that open the Console signed in, from the Master Samp Console. Only a hash is kept. Added 2 January 2027.
    access: "platform", grants: [],
    columns: {
      admin_id: {"required": true, "type": "uuid"},
      code_hash: {"required": true, "type": "string"},
      expires_at: {"required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      // The name of the Master admin who opened it, for the audit log.
      opened_by: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "master_launch_codes_pkey", "primary": true},
      {"cols": [{"col": "code_hash"}], "name": "master_launch_codes_code_hash"},
    ],
    fks: [
      {"cols": ["admin_id"], "onDelete": "cascade", "ref": "platform_admins", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "expires_at"}], "name": "master_launch_codes_expires"},
    ],
    checks: [],
  },
  master_request_ids: {
    // Signed requests from the Master Samp Console that were already answered, so that none is accepted twice. A row is
    // only needed for about a minute (apps/api/src/modules/master). Added 2 January 2027.
    access: "platform", grants: [],
    columns: {
      expires_at: {"required": true, "type": "timestamp"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      jti: {"required": true, "type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "master_request_ids_pkey", "primary": true},
      {"cols": [{"col": "jti"}], "name": "master_request_ids_jti"},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "expires_at"}], "name": "master_request_ids_expires"},
    ],
    checks: [],
  },
  credit_notes: {
    // Refunds and credits against a client's invoices, issued from the Console (billing:refund). A refund returns
    // money (through the gateway the invoice was paid with, or recorded as a bank transfer); a credit is a balance
    // the client can use on later invoices. The invoice keeps its own number and total; these rows say what came back.
    access: "tenant", grants: ["select"],
    columns: {
      amount: {"required": true, "scale": 2, "type": "decimal"},
      applied_amount: {"default": 0, "required": true, "scale": 2, "type": "decimal"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_by_admin_id: {"type": "uuid"},
      currency: {"required": true, "type": "string"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      invoice_id: {"type": "uuid"},
      kind: {"enum": ["refund", "credit"], "required": true, "type": "string"},
      method: {"enum": ["gateway", "bank_transfer", "account_credit"], "required": true, "type": "string"},
      number: {"required": true, "type": "string"},
      provider_ref: {"type": "string"},
      reason: {"required": true, "type": "string"},
      status: {"default": "issued", "enum": ["issued", "void"], "required": true, "type": "string"},
      tenant_id: {"required": true, "type": "uuid"},
      void_reason: {"type": "string"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "credit_notes_pkey", "primary": true},
      {"cols": [{"col": "number"}], "name": "credit_notes_number"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["invoice_id"], "onDelete": "set_null", "ref": "invoices", "refCols": ["id"]},
    ],
    indexes: [
      {"name": "credit_notes_by_tenant", "cols": [{"col": "tenant_id"}, {"col": "created_at", "desc": true}]},
      {"name": "credit_notes_by_invoice", "cols": [{"col": "invoice_id"}]},
    ],
    checks: [
      "CHECK ((amount > (0)::numeric))",
      "CHECK ((applied_amount >= (0)::numeric))",
      "CHECK ((length(reason) >= 3))",
    ],
  },
  platform_request_metrics: {
    // API response times and errors per minute and route group, written by the API (RequestMetricsService) and read
    // by System health. Kept 30 days.
    access: "platform", grants: [],
    columns: {
      count: {"default": 0, "required": true, "type": "int"},
      errors: {"default": 0, "required": true, "type": "int"},
      client_errors: {"default": 0, "required": true, "type": "int"},
      // Counts per response-time bucket (contracts-free: upper bounds 50, 100, 250, 500, 1000, 2500, 5000 ms, +inf).
      histogram: {"default": {"json": []}, "required": true, "type": "int[]"},
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      instance: {"required": true, "type": "string"},
      max_ms: {"default": 0, "required": true, "type": "int"},
      minute: {"required": true, "type": "timestamp"},
      service: {"required": true, "type": "string"},
      total_ms: {"default": 0, "required": true, "type": "int"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_request_metrics_pkey", "primary": true},
      {"cols": [{"col": "minute"}, {"col": "service"}, {"col": "instance"}], "name": "platform_request_metrics_minute"},
    ],
    fks: [],
    indexes: [
      {"name": "platform_request_metrics_recent", "cols": [{"col": "minute", "desc": true}]},
    ],
    checks: [],
  },
  // Issue #89 (migration 0210) -------------------------------------------------------------------------------------
  email_templates: {
    // A company's own email designs (issue #89 point 13): imported HTML for every email (key layout) or for one kind
    // of email (account, notification, recruitment, communication). Reset switches one off; nothing is deleted.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"type": "string"},
      subject: {"type": "string"},
      html: {"required": true, "type": "string"},
      active: {"default": true, "required": true, "type": "bool"},
      version: {"default": 1, "required": true, "type": "int"},
      source_file_name: {"type": "string"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "email_templates_key"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  email_studio_settings: {
    // Email Studio (migration 0680, 23 December 2026): one row per company, Super Workspace. What the HR and Employee
    // Workspaces may do (distribution), approvals, tracking, the on/off switch of each activity email (toggles, and per
    // HR Workspace in hr_toggles), sender names per level, and how far the trigger engine has read the audit trail and punches.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      distribution: {"default": {"json": {}}, "required": true, "type": "json"},
      approval_required: {"default": false, "required": true, "type": "bool"},
      tracking: {"default": false, "required": true, "type": "bool"},
      toggles: {"default": {"json": {}}, "required": true, "type": "json"},
      hr_toggles: {"default": {"json": {}}, "required": true, "type": "json"},
      senders: {"default": {"json": {}}, "required": true, "type": "json"},
      domain_check: {"type": "json"},
      cursor_seq: {"type": "int"},
      cursor_punch_at: {"type": "timestamp"},
      cursor_punch_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      daily_on: {"type": "string"},
      started_at: {"type": "timestamp"},
      last_run_at: {"type": "timestamp"},
      last_error: {"type": "string"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "email_studio_settings_tenant"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
    ],
    checks: [],
  },
  email_studio_templates: {
    // Email Studio templates of a company: changes to a library email (event_key) or custom templates (event_key null).
    // scope company = Super Workspace; hr = one HR Workspace's own copy (owner_id = HR Workspace id, or 'central');
    // personal = one person's (owner_id = membership id). pending holds a change waiting for Super Workspace approval.
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      event_key: {"type": "string"},
      category: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      subject: {"required": true, "type": "string"},
      preheader: {"default": "", "required": true, "type": "string"},
      design: {"required": true, "type": "string"},
      use_brand_colours: {"default": false, "required": true, "type": "bool"},
      blocks: {"default": {"json": []}, "required": true, "type": "json"},
      html: {"type": "string"},
      scope: {"default": "company", "enum": ["company", "hr", "personal"], "required": true, "type": "string"},
      owner_id: {"type": "string"},
      status: {"default": "draft", "enum": ["draft", "active", "inactive", "pending_approval", "rejected"], "required": true, "type": "string"},
      version: {"default": 1, "required": true, "type": "int"},
      source_id: {"type": "string"},
      pending: {"type": "json"},
      approval_note: {"type": "string"},
      created_by: {"type": "uuid"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_templates_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "event_key"}, {"col": "scope"}], "name": "email_studio_templates_event"},
    ],
    checks: [],
  },
  email_studio_template_versions: {
    // Every saved version of an Email Studio template (version history and restore).
    access: "tenant", grants: ["insert", "select", "delete"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      template_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
      snapshot: {"default": {"json": {}}, "required": true, "type": "json"},
      note: {"type": "string"},
      by: {"type": "uuid"},
      by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_template_versions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "template_id"}, {"col": "version"}], "name": "email_studio_template_versions_key"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
    ],
    checks: [],
  },
  email_studio_branding: {
    // Company Branding & Email Identity: the company's (scope company) or one HR Workspace's own (scope hr, when allowed).
    // data holds the form (names, colours, socials, asset ids).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      scope: {"default": "company", "enum": ["company", "hr"], "required": true, "type": "string"},
      owner_id: {"type": "string"},
      data: {"default": {"json": {}}, "required": true, "type": "json"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_branding_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "scope"}, {"col": "owner_id", "nullEqual": true}], "name": "email_studio_branding_scope"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
    ],
    checks: [],
  },
  email_studio_assets: {
    // Pictures uploaded for emails (logo, header, banner, footer, signature, letterhead). Served to mail clients at
    // /email-links/asset/<public_token> without sign-in, because a mail client cannot sign in.
    access: "tenant", grants: ["insert", "select", "delete"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      kind: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      content_type: {"required": true, "type": "string"},
      size: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      public_token: {"required": true, "type": "string"},
      width: {"type": "int"},
      height: {"type": "int"},
      created_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_assets_pkey", "primary": true},
      {"cols": [{"col": "public_token"}], "name": "email_studio_assets_token"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
    ],
    checks: [],
  },
  email_studio_rules: {
    // Email Automation Rules: when an activity happens (event_key), email these recipients this template, now or later,
    // with reminders. Sent emails carry rule_id; fired/sent/failed count the rule's work.
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      event_key: {"required": true, "type": "string"},
      enabled: {"default": true, "required": true, "type": "bool"},
      sender: {"default": "super", "enum": ["super", "hr"], "required": true, "type": "string"},
      recipients: {"default": {"json": []}, "required": true, "type": "string[]"},
      emails: {"default": {"json": []}, "required": true, "type": "string[]"},
      template_ref: {"required": true, "type": "string"},
      conditions: {"default": {"json": []}, "required": true, "type": "json"},
      delay_minutes: {"default": 0, "required": true, "type": "int"},
      repeat_every_hours: {"default": 0, "required": true, "type": "int"},
      repeat_times: {"default": 0, "required": true, "type": "int"},
      scope: {"default": "company", "enum": ["company", "hr"], "required": true, "type": "string"},
      owner_id: {"type": "string"},
      fired: {"default": 0, "required": true, "type": "int"},
      sent: {"default": 0, "required": true, "type": "int"},
      failed: {"default": 0, "required": true, "type": "int"},
      last_fired_at: {"type": "timestamp"},
      created_by: {"type": "uuid"},
      updated_by: {"type": "uuid"},
      updated_by_name: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_rules_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "event_key"}], "name": "email_studio_rules_event"},
    ],
    checks: [],
  },
  email_studio_events: {
    // Activities Email Studio picked up (audit trail, punches, daily checks, notifications with rules): one row per
    // activity, deduplicated by dedupe_key, processed once into emails.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      event_key: {"required": true, "type": "string"},
      source: {"enum": ["audit", "punch", "daily", "notice", "test"], "required": true, "type": "string"},
      occurred_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      subject_membership_id: {"type": "uuid"},
      subject_employee_id: {"type": "uuid"},
      actor_membership_id: {"type": "uuid"},
      resource_type: {"type": "string"},
      resource_id: {"type": "string"},
      vars: {"default": {"json": {}}, "required": true, "type": "json"},
      link: {"type": "string"},
      dedupe_key: {"required": true, "type": "string"},
      status: {"default": "pending", "enum": ["pending", "done", "failed"], "required": true, "type": "string"},
      emails: {"default": 0, "required": true, "type": "int"},
      processed_at: {"type": "timestamp"},
      attempts: {"default": 0, "required": true, "type": "int"},
      last_error: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_events_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "dedupe_key"}], "name": "email_studio_events_dedupe"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "status"}, {"col": "occurred_at"}], "name": "email_studio_events_pending", "where": [{"col": "status", "op": "eq", "value": "pending"}]},
    ],
    checks: [],
  },
  email_studio_unsubscribes: {
    // People who unsubscribed from a non-essential Email Studio category (engagement emails). Security and work emails
    // are never unsubscribed.
    access: "tenant", grants: ["insert", "select", "delete"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      email: {"required": true, "type": "citext"},
      category: {"required": true, "type": "string"},
      // link (the unsubscribe link in an email) or preferences (My emails).
      source: {"default": "link", "enum": ["link", "preferences"], "required": true, "type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "email_studio_unsubscribes_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "email"}, {"col": "category"}], "name": "email_studio_unsubscribes_key"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
    ],
    checks: [],
  },
  platform_email_studio: {
    // Console > Email Studio: the module's global settings (key global: data) and SAMPLEDGE's own email branding,
    // and per company overrides (key company:<tenant id>).
    access: "platform", grants: [], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      data: {"default": {"json": {}}, "required": true, "type": "json"},
      updated_by: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_email_studio_pkey", "primary": true},
      {"cols": [{"col": "key"}], "name": "platform_email_studio_key"},
    ],
    fks: [],
    indexes: [
    ],
    checks: [],
  },
  platform_email_templates: {
    // Console default templates: change a library email for every company (event_key), or a ready design every company
    // sees in its library (event_key null). Companies' own changes win over these.
    access: "shared", grants: ["select"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      event_key: {"type": "string"},
      category: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      subject: {"required": true, "type": "string"},
      preheader: {"default": "", "required": true, "type": "string"},
      design: {"required": true, "type": "string"},
      use_brand_colours: {"default": false, "required": true, "type": "bool"},
      blocks: {"default": {"json": []}, "required": true, "type": "json"},
      html: {"type": "string"},
      status: {"default": "active", "enum": ["draft", "active", "inactive"], "required": true, "type": "string"},
      version: {"default": 1, "required": true, "type": "int"},
      updated_by: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "platform_email_templates_pkey", "primary": true},
    ],
    fks: [],
    indexes: [
      {"cols": [{"col": "event_key"}], "name": "platform_email_templates_event"},
    ],
    checks: [],
  },
  form_settings: {
    // A form's configuration, one row per form (employee_create: work email domains and the Add Employee fields).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      form_key: {"required": true, "type": "string"},
      settings: {"default": {"json": {}}, "type": "json"},
      version: {"default": 1, "required": true, "type": "int"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "form_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "form_key"}], "name": "form_settings_form_key"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  form_values: {
    // Values typed into the fields the Super Workspace added in Form management to a form without a record type of
    // its own (requests, expense claims, helpdesk questions, goals), one row per record (1 December 2026). Values are
    // kept when a field is hidden or deleted from the form.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      form_key: {"required": true, "type": "string"},
      record_id: {"required": true, "type": "uuid"},
      // { x_field_key: "value" }
      values: {"default": {"json": {}}, "required": true, "type": "json"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "form_values_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "form_key"}, {"col": "record_id"}], "name": "form_values_record"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  onboarding_doc_categories: {
    // Categories of the onboarding document library (A. Identity Verification ...), owned by the Super Workspace.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      description: {"type": "string"},
      sort: {"default": 0, "required": true, "type": "int"},
      built_in: {"default": false, "required": true, "type": "bool"},
      archived_at: {"type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "onboarding_doc_categories_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "onboarding_doc_categories_key"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  onboarding_doc_items: {
    // One document of the onboarding library: how it is asked for (formats, size, files) and how HR checks it.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      category_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      requirement: {"enum": ["mandatory", "conditional", "optional", "role_specific"], "required": true, "type": "string"},
      description: {"type": "string"},
      instructions: {"type": "string"},
      formats: {"default": {"json": ["pdf", "image"]}, "required": true, "type": "string[]"},
      max_mb: {"default": 5, "required": true, "type": "int"},
      multiple: {"default": false, "required": true, "type": "bool"},
      max_files: {"default": 1, "required": true, "type": "int"},
      verification: {"type": "string"},
      type_key: {"default": "custom", "required": true, "type": "string"},
      sensitive: {"default": false, "required": true, "type": "bool"},
      active: {"default": true, "required": true, "type": "bool"},
      sort: {"default": 0, "required": true, "type": "int"},
      built_in: {"default": false, "required": true, "type": "bool"},
      archived_at: {"type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "onboarding_doc_items_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "onboarding_doc_items_key"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "category_id"}, {"col": "sort"}], "name": "onboarding_doc_items_category"}],
    checks: [],
  },
  onboarding_doc_templates: {
    // A checklist template (Standard, Intern, Contract ...): library documents, each required or optional, and the
    // departments and employment types it is suggested for.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      key: {"required": true, "type": "string"},
      name: {"required": true, "type": "string"},
      description: {"type": "string"},
      items: {"default": {"json": []}, "required": true, "type": "json"},
      department_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      employment_types: {"default": {"json": []}, "required": true, "type": "string[]"},
      is_default: {"default": false, "required": true, "type": "bool"},
      active: {"default": true, "required": true, "type": "bool"},
      built_in: {"default": false, "required": true, "type": "bool"},
      archived_at: {"type": "timestamp"},
      created_by_membership_id: {"type": "uuid"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "onboarding_doc_templates_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "key"}], "name": "onboarding_doc_templates_key"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  onboarding_checklists: {
    // The onboarding documents assigned to one employee. Its items are document_requests (checklist_id), so HR and
    // the employee read the same records. Completed checklists are archived, never deleted.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      hr_workspace_id: {"type": "uuid"},
      template_id: {"type": "uuid"},
      template_name: {"type": "string"},
      status: {"default": "active", "enum": ["active", "completed", "cancelled"], "required": true, "type": "string"},
      total: {"default": 0, "required": true, "type": "int"},
      mandatory_total: {"default": 0, "required": true, "type": "int"},
      approved: {"default": 0, "required": true, "type": "int"},
      pending_approval: {"default": 0, "required": true, "type": "int"},
      percent: {"default": 0, "required": true, "type": "int"},
      due_on: {"type": "date"},
      note: {"type": "string"},
      assigned_by_membership_id: {"required": true, "type": "uuid"},
      requester_level: {"enum": ["super_workspace", "hr_workspace"], "required": true, "type": "string"},
      all_submitted_at: {"type": "timestamp"},
      completed_at: {"type": "timestamp"},
      archived_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "onboarding_checklists_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "onboarding_checklists_one_active", "where": [{"col": "status", "op": "eq", "value": "active"}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at", "desc": true}], "name": "onboarding_checklists_status"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "created_at", "desc": true}], "name": "onboarding_checklists_employee"},
    ],
    checks: [],
  },
  onboarding_library_requests: {
    // HR asking the Super Workspace for a document the library lacks, or for permission to manage the library.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      kind: {"enum": ["document", "permission"], "required": true, "type": "string"},
      name: {"type": "string"},
      category_id: {"type": "uuid"},
      requirement: {"type": "string"},
      reason: {"required": true, "type": "string"},
      hr_workspace_id: {"type": "uuid"},
      requested_by_membership_id: {"required": true, "type": "uuid"},
      status: {"default": "open", "enum": ["open", "approved", "declined"], "required": true, "type": "string"},
      decided_by_membership_id: {"type": "uuid"},
      decision_note: {"type": "string"},
      decided_at: {"type": "timestamp"},
      item_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "onboarding_library_requests_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at", "desc": true}], "name": "onboarding_library_requests_status"}],
    checks: [],
  },
  leave_status_rules: {
    // A leave type's rule by employment status (issue #89): no leave during probation, and the days credited
    // automatically when the person becomes permanent. Set by the Super Workspace or HR.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      probation: {"default": "allowed", "enum": ["no_leave", "allowed"], "required": true, "type": "string"},
      on_confirmation_days: {"scale": 2, "type": "decimal"},
      prorate: {"default": false, "required": true, "type": "bool"},
      // Carry forward (3 December 2026): the share of last year's unused quantity moved to the new year, capped at
      // carry_forward_max_days, for people on probation too or not. Automatic from carry_forward_from_year on.
      carry_forward_percent: {"type": "int"},
      carry_forward_max_days: {"scale": 2, "type": "decimal"},
      carry_forward_probation: {"enum": ["include", "exclude"], "type": "string"},
      carry_forward_from_year: {"type": "int"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "leave_status_rules_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "leave_type_id"}], "name": "leave_status_rules_type"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  work_schedule_rules: {
    // Work schedule & holiday management (issue #93): a holiday, weekly off, work from home or special working day
    // for everyone, for named people, or for the people of some HR Workspaces, on dates or on weekdays. Feeds the
    // attendance engine and the leave day count (contracts work-schedules.ts). Removed entries are kept (removed_at).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      // event: a company event on the holiday calendar (1 December 2026), shown and greeted, never changes the day.
      day_type: {"enum": ["holiday", "weekly_off", "wfh", "working", "event"], "required": true, "type": "string"},
      pattern: {"default": "dates", "enum": ["dates", "weekly"], "required": true, "type": "string"},
      start_date: {"required": true, "type": "date"},
      end_date: {"type": "date"},
      weekdays: {"default": {"json": []}, "required": true, "type": "int[]"},
      reason: {"required": true, "type": "string"},
      holiday_kind: {"enum": ["public", "company", "festival"], "type": "string"},
      // The emoji shown with the day on calendars and in the dashboard greeting (holiday calendar).
      emoji: {"type": "string"},
      wfh_attendance: {"enum": ["check_in", "auto_present"], "type": "string"},
      applies_to: {"default": "all", "enum": ["all", "selected"], "required": true, "type": "string"},
      employee_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      hr_workspace_ids: {"type": "uuid[]"},
      created_by_membership_id: {"type": "uuid"},
      updated_by_membership_id: {"type": "uuid"},
      removed_at: {"type": "timestamp"},
      removed_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "work_schedule_rules_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"name": "work_schedule_rules_dates", "cols": [{"col": "tenant_id"}, {"col": "start_date"}]},
    ],
    checks: [],
  },
  holiday_calendar_settings: {
    // The Super Workspace's choices for the holiday calendar (1 December 2026, contracts holiday-calendar.ts): whether
    // HR Workspaces and Employee Workspaces may mark days, and which dashboard greetings show. One row per company;
    // without one the defaults apply (HR yes, Employee no, reminder and weekend greetings on).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      hr_may_mark: {"default": true, "required": true, "type": "bool"},
      employee_may_mark: {"default": false, "required": true, "type": "bool"},
      reminder_day_before: {"default": true, "required": true, "type": "bool"},
      weekend_greeting: {"default": true, "required": true, "type": "bool"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "holiday_calendar_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "holiday_calendar_settings_tenant"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  weekly_off_rules: {
    // Weekly offs (1 December 2026, contracts attendance-calendar.ts): the company's (set by the Super Workspace) or
    // one HR Workspace's off days, any weekdays and optionally only some weeks of the month (2nd and 4th Saturday),
    // from a date on. Each change is a new row, so earlier days keep the weekly off they had. An HR Workspace row with
    // days null follows the company again. Replaces the holiday calendar's weekdays wherever a row applies.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      scope: {"enum": ["company", "hr_workspace"], "required": true, "type": "string"},
      hr_workspace_id: {"type": "uuid"},
      // [{weekday: 0-6 (Sunday 0), weeks: [1-5] or [] for every week}], or null (HR Workspace follows the company).
      days: {"type": "json"},
      effective_from: {"required": true, "type": "date"},
      note: {"type": "string"},
      created_by_membership_id: {"type": "uuid"},
      removed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "weekly_off_rules_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"name": "weekly_off_rules_scope", "cols": [{"col": "tenant_id"}, {"col": "scope"}, {"col": "effective_from"}]},
    ],
    checks: [],
  },
  comp_off_requests: {
    // An employee's request for compensatory off for working on a weekly off or holiday (issue #89). Approved by
    // their manager or HR; approval credits the Compensatory Off leave type.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      leave_type_id: {"required": true, "type": "uuid"},
      work_date: {"required": true, "type": "date"},
      day_kind: {"enum": ["weekly_off", "holiday"], "required": true, "type": "string"},
      holiday_name: {"type": "string"},
      days: {"required": true, "scale": 2, "type": "decimal"},
      reason: {"required": true, "type": "string"},
      worked_minutes: {"type": "int"},
      status: {"default": "pending", "enum": ["pending", "approved", "rejected", "cancelled"], "required": true, "type": "string"},
      approval_request_id: {"type": "uuid"},
      requested_by_membership_id: {"required": true, "type": "uuid"},
      decided_by_membership_id: {"type": "uuid"},
      decided_comment: {"type": "string"},
      decided_at: {"type": "timestamp"},
      ledger_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "comp_off_requests_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "work_date"}], "name": "comp_off_requests_one_per_day", "where": [{"col": "status", "op": "in", "value": ["pending", "approved"]}]},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "employee_id"], "onDelete": "cascade", "ref": "employees", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "created_at", "desc": true}], "name": "comp_off_requests_status"}],
    checks: [],
  },
  staff_requests: {
    // A request raised in the Requests section (28 November 2026) by anyone at any level: work from home, leave, early
    // leave, late arrival, comp off, attendance regularization, other (or a category the Super Workspace added). It
    // goes to a primary approver and additional approvers (approval_steps of kind person: at once, any one, or in
    // order, as the category's workflow says) and tells the CC participants. One record whatever the approvers'
    // workspaces; an approver asking for changes sends it back, and the corrected request starts a new round.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      kind: {"enum": ["wfh", "leave", "early_leave", "late_coming", "comp_off", "attendance_regularization", "on_duty", "shift_change", "other", "leave_cancellation", "half_day"], "required": true, "type": "string"},
      // The category on the Request settings page (a built-in kind, or one the Super Workspace added).
      category_key: {"type": "string"},
      title: {"type": "string"},
      reason: {"required": true, "type": "string"},
      start_date: {"required": true, "type": "date"},
      end_date: {"required": true, "type": "date"},
      start_time: {"type": "string"},
      end_time: {"type": "string"},
      worked_on: {"type": "date"},
      leave_type_id: {"type": "uuid"},
      requester_membership_id: {"required": true, "type": "uuid"},
      // The requester's employee record, when they have one (attendance and leave use it).
      employee_id: {"type": "uuid"},
      // The approvers in order: the primary approver first, then the additional approvers.
      approver_membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      // People told about the request and its decisions, who do not decide.
      cc_membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      workflow: {"default": "all", "enum": ["any", "all", "sequential"], "required": true, "type": "string"},
      // Supporting documents (comm_files ids).
      attachment_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      status: {"default": "pending", "enum": ["pending", "changes_requested", "approved", "rejected", "cancelled"], "required": true, "type": "string"},
      // The current round's approval; every round's approval, oldest first.
      approval_request_id: {"type": "uuid"},
      approval_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      round: {"default": 1, "required": true, "type": "int"},
      // Leave: the leave request booked with it (pending until approved). Leave cancellation: the leave it cancels.
      leave_request_id: {"type": "uuid"},
      // Leave: the application form details (duration, halves, hours, contact, handover).
      leave_details: {"type": "json"},
      // The type's own form fields (30 November 2026): work location, correction, extra hours, remarks.
      details: {"default": {"json": {}}, "required": true, "type": "json"},
      // Approvers were reminded that it starts soon (Request settings: reminder days).
      reminded_at: {"type": "timestamp"},
      decided_at: {"type": "timestamp"},
      cancelled_at: {"type": "timestamp"},
      cancel_reason: {"type": "string"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "staff_requests_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["tenant_id", "requester_membership_id"], "onDelete": "cascade", "ref": "memberships", "refCols": ["tenant_id", "id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "requester_membership_id"}, {"col": "created_at", "desc": true}], "name": "staff_requests_by_requester"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "kind"}, {"col": "status"}, {"col": "start_date"}], "name": "staff_requests_by_employee_day"},
      {"cols": [{"col": "tenant_id"}, {"col": "approver_membership_ids"}, {"col": "status"}], "name": "staff_requests_by_approver"},
      {"cols": [{"col": "tenant_id"}, {"col": "cc_membership_ids"}], "name": "staff_requests_by_cc"},
    ],
    checks: [],
  },
  request_emails: {
    // Approved-request emails (30 November 2026): after a request is fully approved, its requester emails the
    // approval to their HR manager (To) and reporting manager (CC) as a formal record. It never starts another
    // approval. One row per email sent; its delivery status is copied from email_messages and is "sent" only once the
    // mail server accepted it.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      request_id: {"required": true, "type": "uuid"},
      sender_membership_id: {"required": true, "type": "uuid"},
      // Which type's email it was (wfh, leave_pl, leave_cl, ...).
      form_key: {"required": true, "type": "string"},
      to_membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      cc_membership_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      // The addresses as they were when it was sent.
      to_emails: {"default": {"json": []}, "required": true, "type": "string[]"},
      cc_emails: {"default": {"json": []}, "required": true, "type": "string[]"},
      subject: {"required": true, "type": "string"},
      body: {"required": true, "type": "string"},
      email_message_id: {"type": "uuid"},
      status: {"default": "sending", "enum": ["sending", "sent", "failed", "not_sent"], "required": true, "type": "string"},
      error: {"type": "string"},
      attempts: {"default": 0, "required": true, "type": "int"},
      sent_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "request_emails_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "request_id"}, {"col": "created_at", "desc": true}], "name": "request_emails_by_request"},
      {"cols": [{"col": "tenant_id"}, {"col": "sender_membership_id"}, {"col": "created_at", "desc": true}], "name": "request_emails_by_sender"},
      {"cols": [{"col": "status"}], "name": "request_emails_sending", "where": [{"col": "status", "op": "eq", "value": "sending"}]},
    ],
    checks: [],
  },
  staff_request_events: {
    // The history of a request (28 November 2026): submitted, each approver's decision, changes asked, corrected,
    // comments, reminders, cancelled. Never changed afterwards.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      request_id: {"required": true, "type": "uuid"},
      action: {"enum": ["submitted", "approved", "rejected", "changes_requested", "resubmitted", "commented", "cancelled", "completed", "reminded", "cancellation_requested", "emailed"], "required": true, "type": "string"},
      membership_id: {"type": "uuid"},
      comment: {"type": "string"},
      round: {"type": "int"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "staff_request_events_pkey", "primary": true},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "request_id"}, {"col": "created_at"}], "name": "staff_request_events_by_request"},
    ],
    checks: [],
  },
  request_settings: {
    // The Request settings page (one row per workspace): categories, their workflow, attachments and levels; how
    // approved leave is cancelled; reminders; default approvers.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      settings: {"required": true, "type": "json"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "request_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "request_settings_tenant"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
    ],
    indexes: [],
    checks: [],
  },
  org_chart_nodes: {
    // The Organization Hierarchy (1 December 2026): one box per row, a tree through parent_id. A person box names an
    // employee (employee_id) or a name typed; a department box names a department. Built by the Super Workspace, and
    // by an HR Workspace it handed the hierarchy to; everyone sees it.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      parent_id: {"type": "uuid"},
      kind: {"enum": ["founder", "ceo", "director", "department", "head", "manager", "lead", "employee"], "required": true, "type": "string"},
      employee_id: {"type": "uuid"},
      department_id: {"type": "uuid"},
      name: {"type": "string"},
      title: {"type": "string"},
      description: {"type": "string"},
      tone: {"type": "string"},
      sort_order: {"default": 0, "required": true, "type": "int"},
      created_by: {"type": "uuid"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "org_chart_nodes_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "parent_id"}, {"col": "sort_order"}], "name": "org_chart_nodes_parent"},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "org_chart_nodes_employee"},
    ],
    checks: [],
  },
  org_charts: {
    // The Organization Hierarchy's own title and tagline, one row per company (1 December 2026).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      title: {"default": "Organization Hierarchy", "required": true, "type": "string"},
      tagline: {"type": "string"},
      // Leadership tags (1 December 2026): the designations the Super Workspace allows ([{ label, kind, description }])
      // and the tags SampCrew gives by itself ({ reportingManager, departmentHead, hrManager, hrCatalogueOnly }).
      role_tag_catalogue: {"type": "json"},
      role_tag_settings: {"type": "json"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "org_charts_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "org_charts_tenant"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  // ---------------------------------------------------------------------------------------------------------------
  // HR Policies & Compliance (1 December 2026, Kunal). Added by 0460.
  hr_policies: {
    // One row per policy: the head the Super Workspace edits. Its content (title, description, clauses) reaches HR and
    // Employee Workspaces only when published as a version (hr_policy_versions); its settings (shown/hidden, mandatory,
    // who it applies to, dates, acknowledgment deadline) take effect at once. A delete sets deleted_at: the versions and
    // every acknowledgment stay.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      // POL-0001, from seq (unique per company, never reused).
      code: {"required": true, "type": "string"},
      seq: {"required": true, "type": "int"},
      title: {"required": true, "type": "string"},
      category: {"enum": ["monetary", "non_monetary", "statutory", "department", "operational"], "required": true, "type": "string"},
      subject: {"default": "other", "required": true, "type": "string"},
      description: {"default": "", "required": true, "type": "string"},
      status: {"default": "draft", "enum": ["draft", "published", "archived"], "required": true, "type": "string"},
      review_state: {"default": "none", "enum": ["none", "in_review", "approved", "changes_requested"], "required": true, "type": "string"},
      review_note: {"type": "string"},
      priority: {"default": "mandatory", "enum": ["mandatory", "optional"], "required": true, "type": "string"},
      visible: {"default": true, "required": true, "type": "bool"},
      ack_required: {"default": true, "required": true, "type": "bool"},
      ack_deadline: {"type": "date"},
      effective_from: {"type": "date"},
      review_on: {"type": "date"},
      expires_on: {"type": "date"},
      // { levels, all, hrWorkspaceIds, departmentIds, designationIds, employeeIds } (contracts policyAudience).
      audience: {"default": {"json": {}}, "required": true, "type": "json"},
      appraisal_parameters: {"default": {"json": []}, "required": true, "type": "string[]"},
      salary_areas: {"default": {"json": []}, "required": true, "type": "string[]"},
      state_codes: {"default": {"json": ["IN"]}, "required": true, "type": "string[]"},
      establishment: {"default": "any", "required": true, "type": "string"},
      legal_reference: {"type": "string"},
      template_key: {"type": "string"},
      // The latest published version (0: never published), and whether the head changed since.
      version: {"default": 0, "required": true, "type": "int"},
      dirty: {"default": true, "required": true, "type": "bool"},
      clause_seq: {"default": 0, "required": true, "type": "int"},
      rev: {"default": 0, "required": true, "type": "int"},
      published_at: {"type": "timestamp"},
      archived_at: {"type": "timestamp"},
      deleted_at: {"type": "timestamp"},
      deleted_by: {"type": "uuid"},
      created_by: {"type": "uuid"},
      updated_by: {"type": "uuid"},
      review_reminded_on: {"type": "date"},
      deadline_reminded_on: {"type": "date"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "hr_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "hr_policies_code"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "category"}], "name": "hr_policies_status"},
    ],
    checks: [],
  },
  hr_policy_clauses: {
    // The clauses of a policy's head, each controlled on its own. Removing a clause sets removed_at (its Clause ID is
    // never reused); published versions keep their own copy of every clause.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      // POL-0001-C03.
      code: {"required": true, "type": "string"},
      title: {"required": true, "type": "string"},
      body: {"required": true, "type": "string"},
      sort_order: {"default": 0, "required": true, "type": "int"},
      mandatory: {"default": true, "required": true, "type": "bool"},
      visible: {"default": true, "required": true, "type": "bool"},
      ack_required: {"default": true, "required": true, "type": "bool"},
      effective_from: {"type": "date"},
      audience: {"type": "json"},
      removed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "hr_policy_clauses_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "hr_policy_clauses_code"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}, {"cols": ["policy_id"], "onDelete": "cascade", "ref": "hr_policies", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "policy_id"}, {"col": "sort_order"}], "name": "hr_policy_clauses_policy"}],
    checks: [],
  },
  hr_policy_versions: {
    // Published versions, frozen: a version is never changed or removed by a workspace (insert and select only).
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
      // contracts PolicySnapshot: title, category, subject, description, legal reference and every clause.
      snapshot: {"required": true, "type": "json"},
      // Clause ids added / reworded / removed / only re-set compared with the previous version.
      diff: {"default": {"json": {}}, "required": true, "type": "json"},
      // Whether this version asked everyone for a fresh acknowledgment.
      fresh_ack: {"default": true, "required": true, "type": "bool"},
      change_summary: {"default": "", "required": true, "type": "string"},
      published_by: {"type": "uuid"},
      published_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "hr_policy_versions_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "policy_id"}, {"col": "version"}], "name": "hr_policy_versions_number"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  hr_policy_acknowledgments: {
    // One immutable record per person, policy and version acknowledged (insert and select only): who (the signed-in
    // account and their employee record at that moment), what (version and clause ids), when (server time), from where
    // (IP and device, where the privacy settings allow) and how long the policy was open.
    access: "tenant", grants: ["insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      policy_code: {"required": true, "type": "string"},
      version_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
      membership_id: {"required": true, "type": "uuid"},
      user_id: {"type": "uuid"},
      employee_id: {"type": "uuid"},
      employee_code: {"type": "string"},
      name: {"required": true, "type": "string"},
      level: {"enum": ["super", "hr", "employee"], "required": true, "type": "string"},
      hr_workspace_id: {"type": "uuid"},
      department_id: {"type": "uuid"},
      designation_id: {"type": "uuid"},
      status: {"default": "accepted", "enum": ["accepted"], "required": true, "type": "string"},
      clause_ids: {"default": {"json": []}, "required": true, "type": "uuid[]"},
      clause_codes: {"default": {"json": []}, "required": true, "type": "string[]"},
      declaration: {"required": true, "type": "string"},
      select_all: {"default": false, "required": true, "type": "bool"},
      // One Submit Acknowledgment: every policy ticked together shares the receipt.
      receipt: {"required": true, "type": "string"},
      ip: {"type": "string"},
      user_agent: {"type": "string"},
      client: {"type": "string"},
      session_id: {"type": "uuid"},
      first_opened_at: {"type": "timestamp"},
      open_seconds: {"type": "int"},
      acknowledged_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "hr_policy_acknowledgments_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "policy_id"}, {"col": "version"}], "name": "hr_policy_acknowledgments_once"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "policy_id"}, {"col": "version"}], "name": "hr_policy_acknowledgments_policy"},
      {"cols": [{"col": "tenant_id"}, {"col": "acknowledged_at"}], "name": "hr_policy_acknowledgments_at"},
    ],
    checks: [],
  },
  hr_policy_views: {
    // A policy opened by a person: the screen pings while it stays open, so the time is measured by the server
    // (it shows how long the policy was open, never that it was read or understood).
    access: "tenant", grants: ["insert", "select", "update"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
      membership_id: {"required": true, "type": "uuid"},
      opened_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      last_seen_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "hr_policy_views_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "membership_id"}, {"col": "policy_id"}, {"col": "version"}], "name": "hr_policy_views_person"}],
    checks: [],
  },
  hr_policy_concerns: {
    // Raise a concern / ask for clarification: separate from acknowledging, and never marks a policy accepted.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
      clause_id: {"type": "uuid"},
      clause_code: {"type": "string"},
      membership_id: {"required": true, "type": "uuid"},
      employee_id: {"type": "uuid"},
      hr_workspace_id: {"type": "uuid"},
      kind: {"enum": ["disagree", "clarification", "question"], "required": true, "type": "string"},
      message: {"required": true, "type": "string"},
      status: {"default": "open", "enum": ["open", "answered", "closed"], "required": true, "type": "string"},
      response: {"type": "string"},
      responded_by: {"type": "uuid"},
      responded_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "hr_policy_concerns_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "status"}, {"col": "policy_id"}], "name": "hr_policy_concerns_status"}],
    checks: [],
  },
  hr_policy_files: {
    // Attachments (PDF, DOCX and other supporting documents) of a policy.
    access: "tenant", grants: ["delete", "insert", "select", "update"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      content_type: {"required": true, "type": "string"},
      size: {"required": true, "type": "int"},
      storage_key: {"required": true, "type": "string"},
      sha256: {"type": "string"},
      uploaded_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "hr_policy_files_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "policy_id"}], "name": "hr_policy_files_policy"}],
    checks: [],
  },
  hr_policy_observations: {
    // Appraisal integration: evidence-based observations a reporting manager or HR records about a person and a policy
    // mapped to an appraisal parameter. The person can answer each one. Acknowledgments are never used here.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      parameter: {"required": true, "type": "string"},
      period: {"default": "", "required": true, "type": "string"},
      rating: {"type": "int"},
      positives: {"default": "", "required": true, "type": "string"},
      violations: {"default": "", "required": true, "type": "string"},
      evidence: {"default": "", "required": true, "type": "string"},
      recommendation: {"default": "", "required": true, "type": "string"},
      manager_remarks: {"default": "", "required": true, "type": "string"},
      employee_comment: {"type": "string"},
      employee_commented_at: {"type": "timestamp"},
      recorded_by: {"required": true, "type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "hr_policy_observations_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "hr_policy_observations_employee"}],
    checks: [],
  },
  hr_policy_salary_reviews: {
    // A revised monetary policy opens a salary review of the salary areas it touches (link to Salary Management and
    // My Salary). Pay never changes by itself: someone authorised reviews and makes any change in Salary Management.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      policy_id: {"required": true, "type": "uuid"},
      version: {"required": true, "type": "int"},
      areas: {"default": {"json": []}, "required": true, "type": "string[]"},
      status: {"default": "open", "enum": ["open", "reviewed"], "required": true, "type": "string"},
      note: {"type": "string"},
      reviewed_by: {"type": "uuid"},
      reviewed_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "hr_policy_salary_reviews_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  hr_policy_settings: {
    // One row per company: privacy controls, reminders and the declaration text (contracts policySettingsInput).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      settings: {"default": {"json": {}}, "type": "json"},
      seq: {"default": 0, "required": true, "type": "int"},
      rev: {"default": 0, "required": true, "type": "int"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "hr_policy_settings_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "hr_policy_settings_tenant"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  salary_policies: {
    // My Salary (1 December 2026): the company's salary policy (payroll divisor, half days, PF, ESI, professional tax,
    // company components, payment dates, review stages), one version per effective date. A month is calculated with
    // the version in force on its first day; earlier months keep theirs.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      effective_from: {"required": true, "type": "date"},
      policy: {"default": {"json": {}}, "required": true, "type": "json"},
      note: {"type": "string"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "salary_policies_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "effective_from"}], "name": "salary_policies_by_date"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  employee_salary_profiles: {
    // A person's salary profile: PF / ESI / professional tax as the policy says or switched on or off for them, their
    // own payment day or category, UAN and ESI numbers, voluntary PF and their own exceptions (a loan instalment).
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      profile: {"default": {"json": {}}, "required": true, "type": "json"},
      updated_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_salary_profiles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "employee_salary_profiles_employee"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  salary_adjustments: {
    // One-off earnings or deductions for a person's month (an incentive, KRA, an advance recovery), with the reason.
    // A month already final takes no adjustment: a correction goes into a later month (supplementary).
    access: "tenant", grants: ["delete", "insert", "select"],
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      employee_id: {"required": true, "type": "uuid"},
      month: {"required": true, "type": "string"},
      kind: {"enum": ["earning", "deduction"], "required": true, "type": "string"},
      label: {"required": true, "type": "string"},
      amount: {"required": true, "type": "string"},
      reason: {"required": true, "type": "string"},
      supplementary_for: {"type": "string"},
      created_by_membership_id: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [{"cols": [{"col": "id"}], "name": "salary_adjustments_pkey", "primary": true}],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "month"}, {"col": "employee_id"}], "name": "salary_adjustments_by_month"}],
    checks: [],
  },
  salary_cycles: {
    // A month's salary for the whole company: calculated on the 1st (or by hand), then the review stages the policy
    // names, finalised (locked), payment processing and paid. stage_history records who moved it and when.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      month: {"required": true, "type": "string"},
      status: {"default": "calculated", "enum": ["calculated", "hr_review", "accounts_review", "approval", "finalised", "payment_processing", "paid"], "required": true, "type": "string"},
      stages: {"default": {"json": []}, "required": true, "type": "string[]"},
      stage_history: {"default": {"json": []}, "required": true, "type": "json"},
      policy_id: {"type": "uuid"},
      totals: {"default": {"json": {}}, "required": true, "type": "json"},
      employee_count: {"default": 0, "required": true, "type": "int"},
      exception_count: {"default": 0, "required": true, "type": "int"},
      generated_at: {"type": "timestamp"},
      generated_by_membership_id: {"type": "uuid"},
      finalised_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "salary_cycles_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "month"}], "name": "salary_cycles_month"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  salary_statements: {
    // One person's salary for one month, as the engine worked it out (statement: every line with how it was
    // calculated), the inputs it used, payment status and reference, the payslip and its email delivery history.
    // Locked once the month is finalised.
    access: "tenant", grants: ["delete", "insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      cycle_id: {"required": true, "type": "uuid"},
      month: {"required": true, "type": "string"},
      employee_id: {"required": true, "type": "uuid"},
      department_id: {"type": "uuid"},
      category: {"required": true, "type": "string"},
      statement: {"default": {"json": {}}, "required": true, "type": "json"},
      inputs: {"default": {"json": {}}, "required": true, "type": "json"},
      exceptions: {"default": {"json": []}, "required": true, "type": "string[]"},
      gross_minor: {"default": 0, "required": true, "type": "int"},
      net_minor: {"default": 0, "required": true, "type": "int"},
      status: {"default": "calculated", "enum": ["calculated", "finalised", "on_hold"], "required": true, "type": "string"},
      hold_reason: {"type": "string"},
      pay_date: {"required": true, "type": "date"},
      payment_status: {"default": "pending", "enum": ["pending", "processing", "paid", "on_hold"], "required": true, "type": "string"},
      payment_reference: {"type": "string"},
      paid_on: {"type": "date"},
      payment_note: {"type": "string"},
      payslip_number: {"type": "string"},
      payslip_generated_at: {"type": "timestamp"},
      email_status: {"default": "not_sent", "enum": ["not_sent", "sending", "sent", "failed", "skipped"], "required": true, "type": "string"},
      email_to: {"type": "string"},
      email_message_id: {"type": "uuid"},
      email_sent_at: {"type": "timestamp"},
      email_error: {"type": "string"},
      email_history: {"default": {"json": []}, "required": true, "type": "json"},
      reminder_sent_at: {"type": "timestamp"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "salary_statements_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "cycle_id"}, {"col": "employee_id"}], "name": "salary_statements_person"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["cycle_id"], "onDelete": "cascade", "ref": "salary_cycles", "refCols": ["id"]},
    ],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "employee_id"}, {"col": "month", "desc": true}], "name": "salary_statements_by_employee"}],
    checks: [],
  },
  employee_list_filters: {
    // The Employees list filters of a company (1 December 2026): the staff status, department and workspace dropdowns,
    // their words, order and the rule behind each option. One row per company; missing means SampCrew's defaults.
    access: "tenant", grants: ["insert", "select", "update", "delete"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      settings: {"default": {"json": {}}, "type": "json"},
      rev: {"default": 0, "required": true, "type": "int"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "employee_list_filters_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}], "name": "employee_list_filters_tenant"},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [],
    checks: [],
  },
  // ---------------------------------------------------------------------------------------------------------------
  // Offer letters (3 December 2026, Kunal, item 13). Added by 0560.
  offer_letter_templates: {
    // The company's offer letter templates: plain text with {{placeholders}} (contracts offer-letters.ts). The first
    // one ("Standard offer letter") is added the first time someone opens offer letters. Archived ones stay for the
    // letters made from them; exactly one live template is the default.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      name: {"required": true, "type": "string"},
      title: {"default": "Offer of Employment", "required": true, "type": "string"},
      body: {"required": true, "type": "string"},
      signatory_name: {"type": "string"},
      signatory_title: {"type": "string"},
      is_default: {"default": false, "required": true, "type": "bool"},
      // 4 December 2026 (0600): clauses HR can tick for a letter [{title, body, on}], and the letterhead: a PDF page under
      // every page, header and footer pictures (storage keys, size in mm, alignment), a footer line and page margins.
      clauses: {"default": {"json": []}, "required": true, "type": "json"},
      design: {"default": {"json": {}}, "required": true, "type": "json"},
      archived_at: {"type": "timestamp"},
      created_by: {"type": "uuid"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "offer_letter_templates_pkey", "primary": true},
    ],
    fks: [{"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]}],
    indexes: [{"cols": [{"col": "tenant_id"}, {"col": "archived_at"}, {"col": "name"}], "name": "offer_letter_templates_live"}],
    checks: [],
  },
  offer_letters: {
    // One offer letter: its own copy of the wording (body, with placeholders) and the values typed for it, filled in
    // when shown or downloaded. Started from Add employee (hire_draft_id links it to the hire draft) and linked to the
    // employee when the hire completes. A final letter is locked until it is reopened as a draft.
    access: "tenant", grants: ["insert", "select", "update"], touch: true,
    columns: {
      id: {"default": {"fn": "uuid"}, "required": true, "type": "uuid"},
      tenant_id: {"required": true, "type": "uuid"},
      // OL-0001, numbered per company.
      code: {"required": true, "type": "string"},
      seq: {"required": true, "type": "int"},
      template_id: {"required": true, "type": "uuid"},
      title: {"required": true, "type": "string"},
      body: {"required": true, "type": "string"},
      values: {"default": {"json": {}}, "required": true, "type": "json"},
      currency: {"default": "INR", "required": true, "type": "string"},
      status: {"default": "draft", "enum": ["draft", "final"], "required": true, "type": "string"},
      // Kept for search and lists: the employee name typed in the letter.
      candidate_name: {"type": "string"},
      employee_id: {"type": "uuid"},
      hire_draft_id: {"type": "uuid"},
      finalized_at: {"type": "timestamp"},
      // 4 December 2026 (0600): the salary breakdown [{label, kind, monthly}] and the letter's clauses [{title, body, on}];
      // every email of the letter to the employee [{at, to, with_login, by, email_message_ids}].
      salary: {"default": {"json": []}, "required": true, "type": "json"},
      clauses: {"default": {"json": []}, "required": true, "type": "json"},
      sends: {"default": {"json": []}, "required": true, "type": "json"},
      created_by: {"type": "uuid"},
      updated_by: {"type": "uuid"},
      created_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
      updated_at: {"default": {"fn": "now"}, "required": true, "type": "timestamp"},
    },
    unique: [
      {"cols": [{"col": "id"}], "name": "offer_letters_pkey", "primary": true},
      {"cols": [{"col": "tenant_id"}, {"col": "code"}], "name": "offer_letters_code"},
    ],
    fks: [
      {"cols": ["tenant_id"], "onDelete": "cascade", "ref": "tenants", "refCols": ["id"]},
      {"cols": ["template_id"], "onDelete": "restrict", "ref": "offer_letter_templates", "refCols": ["id"]},
    ],
    indexes: [
      {"cols": [{"col": "tenant_id"}, {"col": "employee_id"}], "name": "offer_letters_employee"},
      {"cols": [{"col": "tenant_id"}, {"col": "hire_draft_id"}], "name": "offer_letters_hire_draft"},
      {"cols": [{"col": "tenant_id"}, {"col": "updated_at", "desc": true}], "name": "offer_letters_recent"},
    ],
    checks: [],
  },
};
