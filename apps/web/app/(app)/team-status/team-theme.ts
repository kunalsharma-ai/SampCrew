import { deepen } from '@crew/contracts';

/**
 * Team Status (30 November 2026, Kunal): each department card looks like its department. The look comes from the
 * department's name (Sales & Marketing gets a megaphone and warm colours, IT a laptop and cool blues ...); a name
 * that matches nothing still gets its own colours, picked steadily from the name so it never changes between visits.
 */
export interface DepartmentTheme { emoji: string; from: string; to: string; glow: string }

const THEMES: { match: RegExp; theme: DepartmentTheme }[] = [
  { match: /sales|marketing|growth|business dev|brand/i, theme: { emoji: '📣', from: '#f97316', to: '#ec4899', glow: 'rgba(249,115,22,0.35)' } },
  { match: /\bit\b|tech|engineer|software|develop|digital|data|product/i, theme: { emoji: '💻', from: '#2563eb', to: '#06b6d4', glow: 'rgba(37,99,235,0.35)' } },
  { match: /financ|account|payroll|audit|treasury/i, theme: { emoji: '💰', from: '#059669', to: '#84cc16', glow: 'rgba(5,150,105,0.35)' } },
  { match: /people|human|\bhr\b|culture|talent|recruit/i, theme: { emoji: '🤝', from: '#db2777', to: '#a855f7', glow: 'rgba(219,39,119,0.35)' } },
  { match: /manufactur|assembly|production|plant|factory|operations|maintenance/i, theme: { emoji: '🏭', from: '#475569', to: '#f59e0b', glow: 'rgba(245,158,11,0.35)' } },
  { match: /quality|\bqa\b|compliance|safety/i, theme: { emoji: '✅', from: '#0d9488', to: '#22c55e', glow: 'rgba(13,148,136,0.35)' } },
  { match: /support|service|customer|help/i, theme: { emoji: '🎧', from: '#7c3aed', to: '#3b82f6', glow: 'rgba(124,58,237,0.35)' } },
  { match: /logistic|supply|warehouse|procure|purchase|transport|store/i, theme: { emoji: '🚚', from: '#0891b2', to: '#a3e635', glow: 'rgba(8,145,178,0.35)' } },
  { match: /research|r&d|lab|science|innovation/i, theme: { emoji: '🧪', from: '#9333ea', to: '#14b8a6', glow: 'rgba(147,51,234,0.35)' } },
  { match: /legal|law|secretarial/i, theme: { emoji: '⚖️', from: '#334155', to: '#6366f1', glow: 'rgba(99,102,241,0.35)' } },
  { match: /admin|facilit|office|management|director|leadership|executive/i, theme: { emoji: '🏢', from: '#4f46e5', to: '#e11d48', glow: 'rgba(79,70,229,0.35)' } },
  { match: /design|creative|content|media/i, theme: { emoji: '🎨', from: '#e11d48', to: '#f59e0b', glow: 'rgba(225,29,72,0.35)' } },
];

const SPARE: DepartmentTheme[] = [
  { emoji: '🚀', from: '#6366f1', to: '#22d3ee', glow: 'rgba(99,102,241,0.35)' },
  { emoji: '🌟', from: '#f59e0b', to: '#ef4444', glow: 'rgba(245,158,11,0.35)' },
  { emoji: '🧩', from: '#10b981', to: '#3b82f6', glow: 'rgba(16,185,129,0.35)' },
  { emoji: '🎯', from: '#ec4899', to: '#8b5cf6', glow: 'rgba(236,72,153,0.35)' },
];

export function departmentTheme(name: string): DepartmentTheme {
  const hit = THEMES.find((t) => t.match.test(name));
  if (hit) return readable(hit.theme);
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return readable(SPARE[h % SPARE.length]!);
}

/** The cards put white text on the gradient, so both ends are deepened until it reads (1 December 2026). */
const readable = (t: DepartmentTheme): DepartmentTheme => ({ ...t, from: deepen(t.from), to: deepen(t.to) });
