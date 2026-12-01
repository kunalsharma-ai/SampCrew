import type { OrgChartView, OrgNodeView, RoleTag } from '@crew/contracts';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '../src/lib/session';
import type { TileTone } from '../src/lib/theme';
import { Card, Field, gradient, Notice, Screen, Text, useLoad, useTheme } from '../src/ui';
import { EmptyState, Icon, Icon3D, SkeletonCard } from '../src/ui/kit';

/** Phone colours and icons for each kind of box (the Web Portal's tree uses the same families). */
const KIND: Record<string, { icon: string; tone: TileTone; label: string }> = {
  founder: { icon: 'trophy', tone: 'orange', label: 'Founder' },
  ceo: { icon: 'diamond', tone: 'pink', label: 'CEO / chief' },
  director: { icon: 'star', tone: 'violet', label: 'Director' },
  department: { icon: 'business', tone: 'green', label: 'Department' },
  head: { icon: 'flag', tone: 'blue', label: 'Head of department' },
  manager: { icon: 'briefcase', tone: 'blue', label: 'Manager' },
  lead: { icon: 'people', tone: 'teal', label: 'Team lead' },
  employee: { icon: 'person', tone: 'teal', label: 'Employee' },
};
const TAG_COLOURS: Record<string, [string, string]> = {
  founder: ['#f59e0b', '#ea580c'], ceo: ['#c026d3', '#7e22ce'], director: ['#7c3aed', '#4f46e5'], head: ['#4f46e5', '#1d4ed8'], hr_manager: ['#e11d48', '#db2777'],
  manager: ['#0284c7', '#2563eb'], lead: ['#0d9488', '#0891b2'], specialist: ['#d97706', '#dc2626'], member: ['#64748b', '#334155'],
};

function Tag({ tag }: { tag: RoleTag }) {
  const [a, b] = TAG_COLOURS[tag.kind] ?? TAG_COLOURS.member!;
  return (
    <View testID="role-tag" style={[{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }, gradient(`linear-gradient(90deg, ${a}, ${b})`, a)]}>
      <Text size={11} weight="700" style={{ color: '#ffffff' }}>{tag.label}</Text>
    </View>
  );
}

/**
 * Organization Hierarchy on the phone (1 December 2026): the company tree as an indented list that opens branch by
 * branch, with search. Read only: the Super Workspace builds it in the Web Portal.
 */
export default function HierarchyScreen() {
  const { api } = useSession();
  const t = useTheme();
  const chart = useLoad(() => api.get<OrgChartView>('/org-hierarchy'), [api]);
  const [q, setQ] = useState('');
  const [shut, setShut] = useState<Set<string>>(new Set());
  const nodes = chart.data?.nodes ?? [];
  const kids = useMemo(() => {
    const m = new Map<string | null, OrgNodeView[]>();
    for (const n of nodes) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n]);
    for (const l of m.values()) l.sort((a, b) => a.order - b.order);
    return m;
  }, [nodes]);
  const term = q.trim().toLowerCase();
  const hits = term ? nodes.filter((n) => [n.name, n.title, n.person?.department, ...(n.person?.roleTags.map((x) => x.label) ?? [])].some((v) => v?.toLowerCase().includes(term))) : [];

  const row = (n: OrgNodeView, depth: number) => {
    const k = KIND[n.kind] ?? KIND.employee!;
    const children = kids.get(n.id) ?? [];
    const open = !shut.has(n.id);
    return (
      <View key={n.id} style={{ marginLeft: depth ? 14 : 0, borderLeftWidth: depth ? 2 : 0, borderColor: t.border, paddingLeft: depth ? 10 : 0 }}>
        <Pressable
          testID="hierarchy-node"
          accessibilityRole="button"
          accessibilityLabel={`${n.name}${n.title ? `, ${n.title}` : ''}`}
          onPress={() => children.length && setShut((s) => { const x = new Set(s); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x; })}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, opacity: pressed ? 0.7 : 1 })}
        >
          <Icon3D name={k.icon} tone={k.tone} size={depth === 0 ? 44 : 36} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="700" size={depth === 0 ? 16 : 15}>{n.name}</Text>
            <Text muted size={12} numberOfLines={2}>{[n.title ?? k.label, n.person?.department].filter(Boolean).join(' · ')}</Text>
            {n.person?.roleTags.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>{n.person.roleTags.map((tag) => <Tag key={tag.label} tag={tag} />)}</View> : null}
          </View>
          {children.length > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Text muted size={12}>{String(n.descendants)}</Text>
              <Icon name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={t.muted} />
            </View>
          )}
        </Pressable>
        {open && children.map((c) => row(c, depth + 1))}
      </View>
    );
  };

  return (
    <Screen onRefresh={() => void chart.reload()}>
      {chart.error && <Notice tone="danger">{chart.error}</Notice>}
      {!chart.data && !chart.error && <SkeletonCard lines={6} />}
      {chart.data && (
        <>
          <View style={[{ borderRadius: 22, padding: 18, gap: 6 }, gradient('linear-gradient(135deg, #4338ca, #7c3aed, #a21caf)', '#6d28d9')]}>
            <Text size={12} weight="700" style={{ color: 'rgba(255,255,255,0.75)', letterSpacing: 1.5 }}>ORGANIZATION HIERARCHY</Text>
            <Text size={20} weight="800" style={{ color: '#ffffff' }} testID="hierarchy-title">{chart.data.title}</Text>
            {chart.data.tagline ? <Text size={13} style={{ color: 'rgba(255,255,255,0.85)' }}>{chart.data.tagline}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
              {[['People', chart.data.stats.people], ['Departments', chart.data.stats.departments], ['Leaders', chart.data.stats.leaders], ['Managers', chart.data.stats.managers]].map(([l, v]) => (
                <View key={String(l)} style={{ backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 }}>
                  <Text size={16} weight="800" style={{ color: '#ffffff' }}>{String(v)}</Text>
                  <Text size={11} style={{ color: 'rgba(255,255,255,0.8)' }}>{String(l)}</Text>
                </View>
              ))}
            </View>
          </View>
          {nodes.length === 0 ? (
            <EmptyState icon="git-network" tone="violet" title="Not ready yet" body="Your Super Workspace is building the company hierarchy. It will show here once it is ready." />
          ) : (
            <>
              <Field label="Find someone" value={q} onChangeText={setQ} placeholder="Name, title, department or tag" testID="hierarchy-search" />
              {term ? (
                <Card>{hits.length ? hits.map((n) => row(n, 0)) : <Text muted>Nobody matches.</Text>}</Card>
              ) : (
                <Card testID="hierarchy-tree">{(kids.get(null) ?? []).map((n) => row(n, 0))}</Card>
              )}
            </>
          )}
        </>
      )}
    </Screen>
  );
}
