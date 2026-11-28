import { RECORD_DELETE_KIND, recordDeletePath } from '@crew/contracts';
import { useState } from 'react';
import { ApiError } from '../lib/api';
import { useSession } from '../lib/session';
import { Button, Notice } from './index';

/**
 * Delete one record from the phone, the same delete as the Web Portal's Delete buttons (DELETE /records/:kind/:id).
 * Shown only when the person was given that delete area (Super Workspace always; an HR Workspace only when the Super
 * Workspace switched the area on for it). The server asks for the password, and api.delete shows the password prompt.
 */
export function DeleteRecordButton({ kind, id, title = 'Delete', onDeleted, testID }: { kind: string; id: string; title?: string; onDeleted?: () => void; testID?: string }) {
  const { api, me } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = RECORD_DELETE_KIND[kind];
  if (!info) return null;
  if (!(me?.deleteAreas ?? []).includes(info.area)) return null;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.delete(recordDeletePath(kind, id));
      onDeleted?.();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'delete_cancelled') return;
      setError(e instanceof ApiError ? e.message : 'Could not delete it.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button title={title} kind="danger" busy={busy} onPress={() => void run()} testID={testID ?? `delete-${kind}`} />
      {error && <Notice tone="danger">{error}</Notice>}
    </>
  );
}
