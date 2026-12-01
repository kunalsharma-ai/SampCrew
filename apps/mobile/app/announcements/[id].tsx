import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ScaledText as RNText } from '../../src/ui/scaled';
import { ApiError } from '../../src/lib/api';
import { openSigned } from '../../src/lib/open';
import { useSession } from '../../src/lib/session';
import type { Announcement, AnnouncementFile } from '../../src/lib/types';
import { Avatar, Button, Card, fmt, Loading, Notice, Screen, Text, useLoad, useTheme } from '../../src/ui';
import { ModuleGate } from '../../src/ui/kit';
import { BannerChip, FileTile, PostBanner, RichPost } from '../../src/ui/post';

const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
function kindOf(f: AnnouncementFile) {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  if (f.type.startsWith('image/')) return { label: 'Picture', color: '#c026d3', icon: 'IMG' };
  if (ext === 'pdf') return { label: 'PDF', color: '#dc2626', icon: 'PDF' };
  if (['doc', 'docx', 'txt'].includes(ext)) return { label: 'Word', color: '#2563eb', icon: 'DOC' };
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { label: 'Excel', color: '#059669', icon: 'XLS' };
  if (['ppt', 'pptx'].includes(ext)) return { label: 'PowerPoint', color: '#ea580c', icon: 'PPT' };
  return { label: 'File', color: '#475569', icon: 'FILE' };
}

function AnnouncementScreenBody() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const t = useTheme();
  // Opening it records that I have read it.
  const { data: a, error, setData } = useLoad(() => api.get<Announcement>(`/announcements/${id}`), [api, id]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!a) return <Screen>{error ? <Notice tone="danger">{error}</Notice> : <Loading />}</Screen>;
  const media = (fileId: string) => (a.media?.[fileId] ? `${api.baseUrl}${a.media[fileId]}` : null);
  const acknowledge = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.post<{ acknowledgedAt: string }>(`/announcements/${a.id}/acknowledge`);
      setData({ ...a, acknowledgedAt: r.acknowledgedAt });
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Could not record it.');
    } finally {
      setBusy(false);
    }
  };
  const open = async (f: AnnouncementFile) => {
    try {
      await openSigned(api, `/announcements/files/${f.id}/link`);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Could not open the file.');
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: a.categoryLabel ?? 'Announcement' }} />
      <View style={{ borderRadius: t.radius + 4, overflow: 'hidden', borderWidth: 1, borderColor: t.border, backgroundColor: t.card }} testID="announcement">
        <PostBanner theme={a.theme ?? 'none'} coverUri={a.cover ? media(a.cover.id) : null} height={230} testID="post-banner">
          <View style={{ padding: 18, gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {a.categoryLabel ? <BannerChip>{a.categoryLabel}</BannerChip> : null}
              {a.priority === 'urgent' ? <BannerChip tone="urgent">Urgent</BannerChip> : a.priority === 'important' ? <BannerChip tone="important">Important</BannerChip> : null}
              {a.pinned ? <BannerChip>Pinned</BannerChip> : null}
            </View>
            <RNText accessibilityRole="header" style={{ color: '#fff', fontSize: 25, fontWeight: '800', lineHeight: 31 }} testID="post-title">{a.title}</RNText>
            {a.summary ? <RNText style={{ color: 'rgba(255,255,255,0.92)', fontSize: 15, lineHeight: 21 }}>{a.summary}</RNText> : null}
          </View>
        </PostBanner>
        <View style={{ padding: 18, gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: t.border }}>
            {a.publishedByName ? <Avatar name={a.publishedByName} size={36} /> : null}
            <View style={{ flex: 1 }}>
              {a.publishedByName ? <Text weight="700" size={14}>{a.publishedByName}</Text> : null}
              <Text muted size={13}>{fmt.date(a.publishedAt)}</Text>
            </View>
          </View>
          {a.html ? <RichPost html={a.html} image={media} testID="post-body" /> : <Text>{a.body}</Text>}
          {a.files && a.files.length > 0 && (
            <View style={{ gap: 8 }} testID="announcement-files">
              <Text weight="700" size={14}>{`Attachments (${a.files.length})`}</Text>
              {a.files.map((f) => <FileTile key={f.id} name={f.name} size={size(f.size)} kind={kindOf(f)} onPress={() => void open(f)} testID="announcement-file" />)}
            </View>
          )}
        </View>
      </View>
      {msg && <Notice tone="danger">{msg}</Notice>}
      {a.requiresAck &&
        (a.acknowledgedAt ? (
          <Notice tone="ok" testID="acknowledged">{`You acknowledged this on ${fmt.dateTime(a.acknowledgedAt)}.`}</Notice>
        ) : (
          <Card>
            <Text>{a.acknowledgedEarlierAt ? 'HR changed this after you acknowledged it. Please read it again and confirm.' : 'HR has asked everyone to confirm they have read this.'}</Text>
            <Button title="I have read this" onPress={acknowledge} busy={busy} testID="acknowledge" />
          </Card>
        ))}
    </Screen>
  );
}

export default function AnnouncementScreen() {
  return (
    <ModuleGate module="announcements">
      <AnnouncementScreenBody />
    </ModuleGate>
  );
}
