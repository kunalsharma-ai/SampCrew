import { Badge, Card, EmptyState } from '@crew/ui';
import { CalendarClock, MapPin, Phone, Video } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { Tile3D } from '../career-art';
import type { CareerContext, CareerInterviewRow } from '../career-types';
import { CareerShell, when } from '../career-ui';

export const metadata: Metadata = { title: 'Career interviews' };

export default async function CareerInterviewsPage({ searchParams }: { searchParams: Promise<{ when?: string }> }) {
  const sp = await searchParams;
  const past = sp.when === 'past';
  const [ctx, rows] = await Promise.all([load<CareerContext>('/career-enquiry/context'), load<CareerInterviewRow[]>(`/career-enquiry/interviews?when=${past ? 'past' : 'upcoming'}`)]);
  const byDay = new Map<string, CareerInterviewRow[]>();
  for (const r of rows) {
    const k = new Date(r.startsAt).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  return (
    <CareerShell ctx={ctx} current="/career-enquiry/interviews" title="Interviews" description="Interviews scheduled for website applicants. Reminders go out an hour before.">
      <div className="mb-4 flex gap-1 rounded-lg border border-border p-0.5 text-xs font-medium sm:w-max" role="group" aria-label="Which interviews">
        <Link href="/career-enquiry/interviews" aria-current={!past ? 'page' : undefined} className={`rounded-md px-3 py-1.5 ${!past ? 'bg-accent text-accent-fg' : 'text-fg-muted'}`}>Upcoming</Link>
        <Link href="/career-enquiry/interviews?when=past" aria-current={past ? 'page' : undefined} className={`rounded-md px-3 py-1.5 ${past ? 'bg-accent text-accent-fg' : 'text-fg-muted'}`}>Past and cancelled</Link>
      </div>
      {rows.length === 0 ? (
        <Card><EmptyState icon={<CalendarClock className="size-5" />} title={past ? 'No past interviews' : 'No interviews coming up'} description="Schedule one from an application’s Interviews tab." /></Card>
      ) : (
        <div className="grid gap-6">
          {[...byDay].map(([d, list]) => (
            <section key={d}>
              <h2 className="mb-2 text-sm font-semibold text-fg">{d}</h2>
              <Card>
                <ul className="divide-y divide-border">
                  {list.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 px-5 py-3 text-[0.8125rem]">
                      <Tile3D tone={i.status === 'scheduled' ? 'teal' : i.status === 'completed' ? 'emerald' : 'slate'}>{i.type === 'video' ? <Video /> : i.type === 'telephonic' ? <Phone /> : <MapPin />}</Tile3D>
                      <span className="min-w-0 flex-1">
                        <Link href={`/career-enquiry/applications/${i.applicationId}?tab=interviews`} className="font-medium text-accent hover:underline">{i.name}</Link>
                        <span className="block text-xs text-fg-muted">{when(i.startsAt)} · {i.typeLabel} · {i.durationMinutes} min{i.interviewer ? ` · ${i.interviewer}` : ''}{i.position ? ` · ${i.position}` : ''} · {i.code}</span>
                      </span>
                      {i.meetingLink && i.status === 'scheduled' && <a href={i.meetingLink} target="_blank" rel="noreferrer noopener" className="text-xs font-medium text-accent hover:underline">Join</a>}
                      <Badge tone={i.status === 'scheduled' ? 'info' : i.status === 'completed' ? 'success' : 'neutral'}>{i.status === 'scheduled' ? 'Scheduled' : i.status === 'completed' ? 'Completed' : 'Cancelled'}</Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}
    </CareerShell>
  );
}
