'use client';
import { ANNOUNCEMENT_THEME_SPECS } from '@crew/contracts';
import { Alert, Button, buttonClass } from '@crew/ui';
import Link from '@/components/app-link';
import { PostBanner } from '@/components/announcements/post';
import { useRunner } from '../../../recruitment/use-runner';
import { deleteAnnouncementTemplateAction } from '../../../helpdesk/actions';
import type { ComposerTemplate } from '../composer';

const GROUPS = [
  { key: 'saved', title: 'Your templates', empty: 'None yet. Make one here, or use "Save as template" while writing an announcement.' },
  { key: 'occasions', title: 'Festivals and occasions', empty: '' },
  { key: 'company', title: 'Company and HR', empty: '' },
] as const;

export function TemplateList({ templates }: { templates: ComposerTemplate[] }) {
  const { pending, notice, run } = useRunner();
  return (
    <div className="grid gap-6">
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {GROUPS.map((g) => {
        const items = templates.filter((t) => t.group === g.key);
        return (
          <section key={g.key} className="grid gap-3">
            <h2 className="text-sm font-semibold">{g.title} <span className="font-normal text-fg-muted">({items.length})</span></h2>
            {items.length === 0 && g.empty && <p className="text-[0.8125rem] text-fg-muted">{g.empty}</p>}
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((t) => (
                <li key={t.id} className="crew-card overflow-hidden rounded-2xl border border-border bg-surface shadow-sm" data-testid="template-card">
                  <PostBanner post={{ theme: t.theme, title: t.title, cover: t.coverFileId && t.coverHref ? { id: t.coverFileId, name: '', type: 'image/png', size: 0, href: t.coverHref } : null }}>
                    <div className="relative px-4 pb-3 pt-10 text-base font-bold leading-snug drop-shadow">{t.title}</div>
                  </PostBanner>
                  <div className="grid gap-2 p-4">
                    <div className="text-[0.8125rem] font-semibold">{t.name}</div>
                    <p className="line-clamp-2 text-xs text-fg-muted">{t.description || t.summary}</p>
                    <p className="text-xs text-fg-subtle">{ANNOUNCEMENT_THEME_SPECS[t.theme].label}{t.createdByName ? ` · by ${t.createdByName}` : ''}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link className={buttonClass('primary', 'sm')} href={`/announcements/manage/new?template=${encodeURIComponent(t.id)}`}>Use</Link>
                      {!t.builtIn && <Link className={buttonClass('secondary', 'sm')} href={`/announcements/manage/templates/${t.id}`}>Edit</Link>}
                      {!t.builtIn && (
                        <Button size="sm" variant="ghost" loading={pending} data-delete-area="communication" data-delete="announcement-template"
                          onClick={() => confirm(`Delete the template "${t.name}"? Announcements made from it do not change.`) && run(() => deleteAnnouncementTemplateAction(t.id))}>Delete</Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
