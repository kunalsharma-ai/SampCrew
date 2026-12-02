import type { RoleTag } from '@crew/contracts';
import { View } from 'react-native';
import { type PersonRef, usePersonTags } from '../lib/role-tags';
import { gradient, Text } from './index';

/** Tag colours by kind, the same families as the Web Portal's tags. */
export const TAG_COLOURS: Record<string, [string, string]> = {
  founder: ['#f59e0b', '#ea580c'], ceo: ['#c026d3', '#7e22ce'], director: ['#7c3aed', '#4f46e5'], head: ['#4f46e5', '#1d4ed8'], hr_manager: ['#e11d48', '#db2777'],
  manager: ['#0284c7', '#2563eb'], lead: ['#0d9488', '#0891b2'], specialist: ['#d97706', '#dc2626'], member: ['#64748b', '#334155'],
};

/** One leadership tag: white text on a gradient pill. */
export function TagPill({ tag, small }: { tag: RoleTag; small?: boolean }) {
  const [a, b] = TAG_COLOURS[tag.kind] ?? TAG_COLOURS.member!;
  return (
    <View testID="role-tag" accessibilityLabel={`${tag.label} tag`} style={[{ borderRadius: 999, paddingHorizontal: small ? 6 : 8, paddingVertical: small ? 1 : 2 }, gradient(`linear-gradient(90deg, ${a}, ${b})`, a)]}>
      <Text size={small ? 10 : 11} weight="700" style={{ color: '#ffffff' }}>{tag.label}</Text>
    </View>
  );
}

/** A row of tags (nothing when there are none). */
export function TagRow({ tags, max = 2, small }: { tags: RoleTag[]; max?: number; small?: boolean }) {
  if (!tags.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
      {tags.slice(0, max).map((t) => <TagPill key={`${t.kind}-${t.label}`} tag={t} small={small} />)}
      {tags.length > max ? <Text muted size={11}>+{tags.length - max}</Text> : null}
    </View>
  );
}

/** A person's leadership tags from the central list. Pass the ids the screen has, or a name unique in the company. */
export function PersonTags({ max = 2, small = true, ...who }: PersonRef & { max?: number; small?: boolean }) {
  return <TagRow tags={usePersonTags(who)} max={max} small={small} />;
}
