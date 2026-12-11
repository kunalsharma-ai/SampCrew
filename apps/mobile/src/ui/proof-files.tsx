import { PROOF_DOCUMENTS_MAX } from '@crew/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { type Api, ApiError } from '../lib/api';
import { photoBytes, pickDocumentPhoto, pickFile, type PickResult } from '../lib/photo';
import { Button, Notice, Row, Text } from './index';

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

/**
 * Supporting files for a profile change on the phone (10 December 2026, Kunal): address proof with an address change,
 * a cancelled cheque or any other bank document with bank details. Each file goes into the employee's documents
 * first; the change sends their ids and HR sees the files in the request.
 */
export function ProofFiles({ api, employeeId, ids, onChange, category, title, testID }: {
  api: Api; employeeId: string; ids: string[]; onChange: (ids: string[]) => void; category: string; title: string; testID: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const add = async (pick: () => Promise<PickResult>) => {
    setError(null);
    const r = await pick();
    if (!r.ok) { if (!r.cancelled) setError(r.message ?? 'Could not open that file.'); return; }
    setBusy(true);
    try {
      const bytes = await photoBytes(r.photo);
      const doc = await api.uploadFile<{ id: string }>('POST', `/employees/${employeeId}/documents`, {
        field: 'file', fileName: r.photo.fileName, type: r.photo.mimeType, bytes, fields: { category, title },
      });
      setNames((n) => ({ ...n, [doc.id]: r.photo.fileName }));
      onChange([...ids, doc.id]);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'The upload did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8 }} testID={testID}>
      <Text size={13} style={{ fontWeight: '600' }}>{title}</Text>
      {ids.map((id, i) => (
        <Row key={id} style={{ justifyContent: 'space-between' }}>
          <Text size={13} style={{ flexShrink: 1 }} testID={`${testID}-file-${i}`}>{names[id] ?? `${title} ${i + 1} attached`}</Text>
          <Button kind="secondary" title="Remove" onPress={() => onChange(ids.filter((x) => x !== id))} testID={`${testID}-remove-${i}`} />
        </Row>
      ))}
      {ids.length < PROOF_DOCUMENTS_MAX && (
        <Row style={{ flexWrap: 'wrap' }}>
          <Button kind="secondary" title="Take a photo" busy={busy} onPress={() => add(() => pickDocumentPhoto('camera', MAX_BYTES))} testID={`${testID}-camera`} />
          <Button kind="secondary" title={ids.length ? 'Attach another file' : 'Choose a file'} busy={busy} onPress={() => add(() => pickFile(TYPES, MAX_BYTES, 'PDF or picture'))} testID={`${testID}-file`} />
        </Row>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </View>
  );
}
