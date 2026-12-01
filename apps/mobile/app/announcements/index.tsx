import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { ScaledText as RNText } from '../../src/ui/scaled';
import { useSession } from '../../src/lib/session';
import type { Announcement } from '../../src/lib/types';
import { Avatar, Badge, fmt, Notice, Screen, Text, useLoad, useReloadOnFocus, useTheme } from '../../src/ui';
import { EmptyState, ModuleGate, SkeletonCard } from '../../src/ui/kit';
import { BannerChip, PostBanner } from '../../src/ui/post';

/** One post on the feed: its banner (cover picture or theme), subject, summary, who and when. */
function PostCard({ a, featured, onPress }: { a: Announcement; featured: boolean; onPress: () => void }) {
  const t = useTheme();
  const { api } = useSession();
  const cover = a.cover && a.media?.[a.cover.id] ? `${api.baseUrl}${a.media[a.cover.id]}` : null;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a.title} testID="announcement-card"
      style={({ pressed }) => ({ borderRadius: t.radius + 4, overflow: 'hidden', borderWidth: 1, borderColor: t.border, backgroundColor: t.card, opacity: pressed ? 0.85 : 1 })}>
      <PostBanner theme={a.theme ?? 'none'} coverUri={cover} height={featured ? 190 : 120}>
        <View style={{ padding: 14, gap: 8 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {a.categoryLabel ? <BannerChip>{a.categoryLabel}</BannerChip> : null}
            {a.priority === 'urgent' ? <BannerChip tone="urgent">Urgent</BannerChip> : a.priority === 'important' ? <BannerChip tone="important">Important</BannerChip> : null}
            {a.pinned ? <BannerChip>Pinned</BannerChip> : null}
          </View>
          {featured && <RNText style={{ color: '#fff', fontSize: 22, fontWeight: '800', lineHeight: 28 }}>{a.title}</RNText>}
        </View>
      </PostBanner>
      <View style={{ padding: 14, gap: 6 }}>
        {!featured && <Text size={16} weight="700">{a.title}</Text>}
        <Text muted size={14} numberOfLines={3}>{a.summary || a.body}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
          {a.publishedByName ? <Avatar name={a.publishedByName} size={22} /> : null}
          <Text muted size={12} style={{ flex: 1 }}>{`${a.publishedByName ? `${a.publishedByName} · ` : ''}${fmt.date(a.publishedAt)}${a.files?.length ? ` · 📎 ${a.files.length}` : ''}`}</Text>
          {a.requiresAck && !a.acknowledgedAt ? <Badge tone="warn">Acknowledge</Badge> : !a.readAt ? <Badge tone="info">New</Badge> : null}
        </View>
      </View>
    </Pressable>
  );
}

/** Announcements addressed to the person as posts, pinned first, with what still needs an acknowledgement. */
function Announcements() {
  const { api } = useSession();
  const router = useRouter();
  const { data, error, loading, reload } = useLoad(() => api.get<Announcement[]>('/announcements'), [api], api.peek<Announcement[]>('/announcements'));
  useReloadOnFocus(reload);
  return (
    <Screen onRefresh={reload} refreshing={loading && !!data}>
      {error && <Notice tone={data ? 'warn' : 'danger'}>{error}</Notice>}
      {!data && !error && <SkeletonCard lines={5} />}
      {data?.length === 0 && <EmptyState icon="megaphone" tone="orange" title="No announcements" body="Company news addressed to you shows here." />}
      {data && data.length > 0 && (
        <View style={{ gap: 14 }} testID="announcements-list">
          {data.map((a, i) => <PostCard key={a.id} a={a} featured={i === 0} onPress={() => router.push(`/announcements/${a.id}`)} />)}
        </View>
      )}
    </Screen>
  );
}

export default function AnnouncementsScreen() {
  return (
    <ModuleGate module="announcements">
      <Announcements />
    </ModuleGate>
  );
}
