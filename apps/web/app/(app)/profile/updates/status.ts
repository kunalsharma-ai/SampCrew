import type { Tone } from '@crew/ui';

export const STATUS: Record<string, [string, Tone]> = {
  pending: ['Waiting for review', 'warning'], info_requested: ['Asked for information', 'info'], approved: ['Approved', 'success'], partly_approved: ['Partly approved', 'accent'],
  rejected: ['Rejected', 'danger'], cancelled: ['Withdrawn', 'neutral'], superseded: ['Replaced', 'neutral'], draft: ['Not sent yet', 'neutral'],
};
