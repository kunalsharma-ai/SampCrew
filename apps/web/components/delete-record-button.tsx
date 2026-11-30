'use client';
import { RECORD_DELETE_KIND } from '@crew/contracts';
import { Button } from '@crew/ui';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { deleteRecordAction } from '@/app/(app)/record-delete-actions';

/**
 * The Delete button for any record (contracts RECORD_DELETE_KINDS). It is hidden where the person's level was not given
 * the record's delete area (data-delete-area), asks for their password first (data-delete, see delete-guard), then
 * deletes the record with what goes with it, and refreshes the page (or goes to `after`).
 */
export function DeleteRecordButton({ kind, id, name, paths = [], after, label = 'Delete', iconOnly = false, onDeleted, className }: {
  kind: string;
  id: string;
  /** What the person sees named in the password prompt ("leave request of Asha, 4 to 5 Dec"). */
  name?: string | null;
  paths?: string[];
  /** Where to go once it is deleted (a detail page of the record). */
  after?: string;
  label?: string;
  iconOnly?: boolean;
  onDeleted?: () => void;
  className?: string;
}) {
  const info = RECORD_DELETE_KIND[kind];
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!info) return null;
  const what = `${name ? `${info.label.toLowerCase()} ${name}` : `this ${info.label.toLowerCase()}`}${info.alsoDeletes ? ` (with ${info.alsoDeletes})` : ''}`;
  return (
    <span className={className}>
      <Button
        data-delete-area={info.area}
        data-delete={what}
        data-record-delete={kind}
        size="sm"
        variant="ghost"
        className="text-danger"
        loading={pending}
        aria-label={iconOnly ? `${label} ${name || info.label.toLowerCase()}` : undefined}
        title={iconOnly ? `${label} ${name || info.label.toLowerCase()}` : undefined}
        onClick={(ev) => {
          ev.stopPropagation();
          start(async () => {
            const r = await deleteRecordAction(kind, id, paths);
            if (!r.ok) return setError(r.message);
            setError(null);
            onDeleted?.();
            if (after) router.push(after);
            else router.refresh();
          });
        }}
      >
        <Trash2 className="size-3.5" aria-hidden />{iconOnly ? null : ` ${label}`}
      </Button>
      {error && <span role="alert" className="ml-2 text-xs text-danger">{error}</span>}
    </span>
  );
}
