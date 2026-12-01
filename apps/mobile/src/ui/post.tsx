import { ANNOUNCEMENT_THEME_SPECS, themeGradient, type AnnouncementTheme } from '@crew/contracts';
import { useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, View, type TextStyle, type ViewStyle } from 'react-native';
import { ScaledText as RNText } from './scaled';
import { openUrl } from '../lib/open';
import { hasBlock, lighten, parsePostHtml, pictureId, readStyle, type PostNode } from '../lib/post-html';
import { gradient, useTheme } from './index';

type El = Extract<PostNode, { kind: 'el' }>;
type Ctx = { base: string; muted: string; accent: string; border: string; soft: string; dark: boolean; image: (id: string) => string | null };

const HEADING: Record<string, number> = { h1: 26, h2: 21, h3: 18, h4: 16 };

/** A picture sized to its own shape once it has loaded. */
function Picture({ uri, alt }: { uri: string; alt?: string }) {
  const [ratio, setRatio] = useState(16 / 9);
  return (
    <Image source={{ uri }} accessibilityLabel={alt || 'Picture'} resizeMode="cover" testID="post-picture"
      onLoad={(e) => { const s = e.nativeEvent.source; if (s?.width && s?.height) setRatio(s.width / s.height); }}
      style={{ width: '100%', aspectRatio: ratio, borderRadius: 14, marginVertical: 6 }} />
  );
}

function inlineStyle(n: El, c: Ctx): TextStyle {
  const s = readStyle(n.attrs.style);
  const out: TextStyle = {};
  if (n.tag === 'b' || n.tag === 'strong' || n.tag === 'th' || s.bold) out.fontWeight = '700';
  if (n.tag === 'i' || n.tag === 'em' || s.italic) out.fontStyle = 'italic';
  const deco = [n.tag === 'u' || s.underline ? 'underline' : '', n.tag === 's' || n.tag === 'strike' || s.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  if (deco) out.textDecorationLine = deco as TextStyle['textDecorationLine'];
  if (n.tag === 'mark' || s.backgroundColor) { out.backgroundColor = s.backgroundColor ?? '#fde68a'; out.color = '#1f2937'; }
  else if (s.color) out.color = c.dark ? lighten(s.color) : s.color;
  if (n.tag === 'a') { out.color = c.accent; out.textDecorationLine = 'underline'; }
  if (n.tag === 'small') out.fontSize = 13;
  if (s.fontSize) out.fontSize = s.fontSize;
  if (n.tag === 'code') out.fontFamily = 'monospace';
  return out;
}

/** Inline content (text, bold, links ...) as nested Text. */
function inline(nodes: PostNode[], c: Ctx, key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    if (n.kind === 'text') return n.text;
    if (n.tag === 'br') return '\n';
    const style = inlineStyle(n, c);
    if (n.tag === 'a' && n.attrs.href) return <RNText key={k} style={style} onPress={() => void openUrl(n.attrs.href!)} accessibilityRole="link">{inline(n.children, c, k)}</RNText>;
    if (n.tag === 'sup' || n.tag === 'sub') return <RNText key={k} style={{ fontSize: 11 }}>{inline(n.children, c, k)}</RNText>;
    return <RNText key={k} style={style}>{inline(n.children, c, k)}</RNText>;
  });
}

/** Groups a list of nodes into blocks: runs of inline content become one paragraph. */
function blocks(nodes: PostNode[], c: Ctx, key: string, textStyle: TextStyle = {}): ReactNode[] {
  const out: ReactNode[] = [];
  let run: PostNode[] = [];
  const flush = () => {
    if (run.some((n) => n.kind === 'el' || n.text.trim())) out.push(<RNText key={`${key}r${out.length}`} style={[{ color: c.base, fontSize: 16, lineHeight: 25 }, textStyle]}>{inline(run, c, `${key}r${out.length}`)}</RNText>);
    run = [];
  };
  nodes.forEach((n, i) => {
    if (n.kind === 'el' && hasBlock(n)) { flush(); out.push(block(n, c, `${key}${i}`, textStyle)); } else run.push(n);
  });
  flush();
  return out;
}

function block(n: El, c: Ctx, key: string, textStyle: TextStyle): ReactNode {
  const s = readStyle(n.attrs.style);
  const align: TextStyle = s.textAlign ? { textAlign: s.textAlign } : {};
  const color: TextStyle = s.color ? { color: c.dark ? lighten(s.color) : s.color } : {};
  switch (n.tag) {
    case 'h1': case 'h2': case 'h3': case 'h4':
      return <RNText key={key} accessibilityRole="header" style={{ color: c.base, fontSize: HEADING[n.tag], lineHeight: HEADING[n.tag]! * 1.3, fontWeight: '800', marginTop: 6, ...align, ...color }}>{inline(n.children, c, key)}</RNText>;
    case 'hr':
      return <View key={key} style={{ height: 1, backgroundColor: c.border, marginVertical: 10 }} />;
    case 'img': {
      const id = pictureId(n.attrs.src);
      const uri = id ? c.image(id) : null;
      return uri ? <Picture key={key} uri={uri} alt={n.attrs.alt} /> : null;
    }
    case 'ul': case 'ol':
      return (
        <View key={key} style={{ gap: 6 }}>
          {n.children.filter((x): x is El => x.kind === 'el' && x.tag === 'li').map((li, i) => (
            <View key={`${key}${i}`} style={{ flexDirection: 'row', gap: 8, paddingLeft: 4 }}>
              <RNText style={{ color: c.accent, fontSize: 16, lineHeight: 25, fontWeight: '700', minWidth: 18 }}>{n.tag === 'ol' ? `${i + 1}.` : '•'}</RNText>
              <View style={{ flex: 1, gap: 6 }}>{blocks(li.children, c, `${key}${i}l`, textStyle)}</View>
            </View>
          ))}
        </View>
      );
    case 'blockquote':
      return (
        <View key={key} style={{ borderLeftWidth: 4, borderLeftColor: c.accent, backgroundColor: c.soft, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, gap: 6 }}>
          {blocks(n.children, c, key, { ...textStyle, fontStyle: 'italic', color: c.muted })}
        </View>
      );
    case 'table': {
      const rows: El[] = [];
      const collect = (x: PostNode) => { if (x.kind === 'el') { if (x.tag === 'tr') rows.push(x); else x.children.forEach(collect); } };
      n.children.forEach(collect);
      // Up to three columns fit a phone screen and wrap their text; wider tables scroll sideways.
      const cols = Math.max(0, ...rows.map((r) => r.children.filter((x) => x.kind === 'el' && (x.tag === 'td' || x.tag === 'th')).length));
      const fit = cols <= 3;
      const table = (
          <View key={fit ? key : undefined} style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, overflow: 'hidden', minWidth: '100%' }} testID="post-table">
            {rows.map((r, ri) => (
              <View key={`${key}${ri}`} style={{ flexDirection: 'row', borderTopWidth: ri ? 1 : 0, borderTopColor: c.border, backgroundColor: r.children.some((x) => x.kind === 'el' && x.tag === 'th') ? c.soft : 'transparent' }}>
                {r.children.filter((x): x is El => x.kind === 'el' && (x.tag === 'td' || x.tag === 'th')).map((cell, ci) => (
                  <View key={`${key}${ri}${ci}`} style={{ flex: Number(cell.attrs.colspan ?? 1), minWidth: fit ? 0 : 110, padding: 9, borderLeftWidth: ci ? 1 : 0, borderLeftColor: c.border }}>
                    {blocks(cell.children, c, `${key}${ri}${ci}c`, { fontSize: 14, lineHeight: 20, ...(cell.tag === 'th' ? { fontWeight: '700' } : {}) })}
                  </View>
                ))}
              </View>
            ))}
          </View>
      );
      return fit ? table : (
        <ScrollView key={key} horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: '100%' }}>{table}</ScrollView>
      );
    }
    case 'figcaption': case 'caption':
      return <RNText key={key} style={{ color: c.muted, fontSize: 13, textAlign: 'center' }}>{inline(n.children, c, key)}</RNText>;
    case 'pre':
      return <RNText key={key} style={{ color: c.base, fontFamily: 'monospace', fontSize: 13, backgroundColor: c.soft, padding: 10, borderRadius: 8 }}>{inline(n.children, c, key)}</RNText>;
    default:
      // p, div, figure, li content, and inline tags that wrap blocks.
      return <View key={key} style={{ gap: 8 }}>{blocks(n.children, c, key, { ...textStyle, ...align, ...color })}</View>;
  }
}

/** An announcement body drawn natively, with pictures from short signed links. */
export function RichPost({ html, image, testID }: { html: string; image: (fileId: string) => string | null; testID?: string }) {
  const t = useTheme();
  const c: Ctx = { base: t.fg, muted: t.muted, accent: t.accent, border: t.border, soft: t.mode === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)', dark: t.mode === 'dark', image };
  return <View style={{ gap: 12 }} testID={testID}>{blocks(parsePostHtml(html), c, 'p')}</View>;
}

/** The banner behind a post's subject: the cover picture, or the theme's gradient and motif. */
export function PostBanner({ theme, coverUri, height = 150, children, testID }: { theme: AnnouncementTheme; coverUri?: string | null; height?: number; children?: ReactNode; testID?: string }) {
  const t = useTheme();
  const spec = ANNOUNCEMENT_THEME_SPECS[theme] ?? ANNOUNCEMENT_THEME_SPECS.none;
  const bg: ViewStyle = theme === 'none' ? gradient(`linear-gradient(125deg, ${t.gradient[0]}, ${t.gradient[1]})`, t.accent) : gradient(themeGradient(theme), spec.colors[1]);
  return (
    <View style={[{ minHeight: height, justifyContent: 'flex-end', overflow: 'hidden' }, bg]} testID={testID}>
      {coverUri ? (
        <>
          <Image source={{ uri: coverUri }} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessibilityIgnoresInvertColors testID="post-cover" />
          <View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, gradient('linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0.2) 55%, rgba(0,0,0,0))', 'rgba(0,0,0,0.35)')]} />
        </>
      ) : (
        <RNText accessibilityElementsHidden importantForAccessibility="no" style={{ position: 'absolute', right: 14, top: 8, fontSize: height > 180 ? 76 : 54, opacity: 0.9 }}>{spec.motif}</RNText>
      )}
      {children}
    </View>
  );
}

/** A small chip on a banner (category, Urgent, Pinned). */
export function BannerChip({ children, tone }: { children: string; tone?: 'urgent' | 'important' }) {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: tone === 'urgent' ? '#dc2626' : tone === 'important' ? '#f59e0b' : 'rgba(255,255,255,0.22)' }}>
      <RNText style={{ color: tone === 'important' ? '#111827' : '#ffffff', fontSize: 11, fontWeight: '700' }}>{children}</RNText>
    </View>
  );
}

/** Opens a file through a signed link. */
export function FileTile({ name, size, kind, onPress, testID }: { name: string; size: string; kind: { label: string; color: string; icon: string }; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Open ${name}`} testID={testID}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.card, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: kind.color, alignItems: 'center', justifyContent: 'center' }}>
        <RNText style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{kind.icon}</RNText>
      </View>
      <View style={{ flex: 1 }}>
        <RNText numberOfLines={1} style={{ color: t.fg, fontSize: 14, fontWeight: '600' }}>{name}</RNText>
        <RNText style={{ color: t.muted, fontSize: 12 }}>{`${kind.label} · ${size}`}</RNText>
      </View>
      <RNText style={{ color: t.accent, fontSize: 13, fontWeight: '700' }}>Open</RNText>
    </Pressable>
  );
}
