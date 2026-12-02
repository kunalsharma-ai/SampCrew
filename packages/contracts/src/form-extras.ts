import { z } from 'zod';

/** Keys of fields added in Form management to a form without a record type of its own. */
export const EXTRA_KEY = /^x_[a-z0-9_]{1,40}$/;

/**
 * The values typed into a form's added fields, as a request body carries them (1 December 2026). Kept in a file of
 * its own so record schemas (requests, expenses, helpdesk, goals) can use it without importing the form catalogue.
 */
export const formExtrasInput = z.record(z.string().regex(EXTRA_KEY), z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])).optional();
export type FormExtrasInput = z.infer<typeof formExtrasInput>;
