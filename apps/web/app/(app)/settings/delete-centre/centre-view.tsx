'use client';
import type { BulkDeleteResult, DeleteCentreItem, DeleteCentreKind } from '@crew/contracts';
import { BULK_DELETE_MAX } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Input, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { Search, Trash2 } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { bulkDeleteAction } from './actions';

/** Every kind of record the person may delete, by area, with how many there are. */
export function DeleteCentreKinds({ kinds }: { kinds: DeleteCentreKind[] }) {
  const [q, setQ] = useState('');
  const shown = kinds.filter((k) => !q || `${k.label} ${k.areaLabel}`.toLowerCase().includes(q.toLowerCase()));
  const areas = [...new Map(shown.map((k) => [k.area, k.areaLabel])).entries()];
  if (!kinds.length) {
    return <Alert tone="info" title="Nothing to delete here">Your level was not given any delete permission. The Super Workspace can hand delete areas to your HR Workspace in Admin Control Centre.</Alert>;
  }
  return (
    <div className="grid gap-5" data-testid="dc-kinds">
      <label className="relative block max-w-sm">
        <span className="sr-only">Find a kind of record</span>
        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-fg-subtle" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a kind of record" className="pl-8" data-testid="dc-kind-search" />
      </label>
      {areas.map(([area, label]) => (
        <section key={area} aria-labelledby={`dc-area-${area}`}>
          <h2 id={`dc-area-${area}`} className="mb-2 text-[0.9375rem] font-semibold">{label}</h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shown.filter((k) => k.area === area).map((k) => (
              <li key={k.kind}>
                <Link href={`/settings/delete-centre?kind=${k.kind}`} data-testid={`dc-kind-${k.kind}`}
                  className="flex h-full items-start justify-between gap-3 rounded-xl border border-border bg-surface p-3 shadow-card hover:shadow-pop">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{k.label}</span>
                    {k.alsoDeletes && <span className="block text-xs text-fg-muted">Also removes {k.alsoDeletes}</span>}
                  </span>
                  <Badge tone={k.count ? 'neutral' : 'info'}>{k.count}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** One kind: search, tick records, and delete the ticked ones or all of them with one password. */
export function DeleteCentreList({ list, q }: { list: { kind: DeleteCentreKind; items: DeleteCentreItem[]; total: number; page: number; pageSize: number }; q: string }) {
  const router = useRouter();
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState(q);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string; failed?: BulkDeleteResult['failed'] } | null>(null);
  const k = list.kind;
  const allOnPage = list.items.length > 0 && list.items.every((i) => ticked.has(i.id));
  const label = k.label.toLowerCase();
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const base = useMemo(() => (p: number) => `/settings/delete-centre?${new URLSearchParams({ kind: k.kind, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`, [k.kind, q]);

  const toggle = (id: string, on: boolean) => setTicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const run = (input: { ids?: string[]; all?: true }) => start(async () => {
    setResult(null);
    const r = await bulkDeleteAction({ kind: k.kind, ...input, ...(input.all && q ? { q } : {}) });
    if (!r.ok || !r.data) { setResult({ ok: false, text: r.message ?? 'Nothing was deleted' }); return; }
    const d = r.data;
    setTicked(new Set());
    setResult({
      ok: d.deleted > 0 && !d.failed.length,
      text: `${d.deleted} of ${d.asked} deleted.${d.deleted ? ' You can restore them from Recently deleted.' : ''}`,
      failed: d.failed,
    });
    router.refresh();
  });

  return (
    <div className="grid gap-4" data-testid="dc-list" data-kind={k.kind}>
      <Link href="/settings/delete-centre" className="text-sm text-accent hover:underline">All kinds of records</Link>
      {result && (
        <Alert tone={result.ok ? 'success' : result.failed?.length && result.text.startsWith('0') ? 'danger' : 'warning'} data-testid="dc-result">
          {result.text}
          {!!result.failed?.length && (
            <ul className="mt-2 list-disc pl-5 text-xs" data-testid="dc-failed">
              {result.failed.slice(0, 20).map((f) => <li key={f.id}><strong>{f.name ?? f.id}</strong>: {f.message}</li>)}
              {result.failed.length > 20 && <li>and {result.failed.length - 20} more</li>}
            </ul>
          )}
        </Alert>
      )}
      <Card>
        <CardHeader
          title={`${k.label} (${list.total})`}
          description={`${k.areaLabel}.${k.alsoDeletes ? ` Each one also removes ${k.alsoDeletes}.` : ''} Records the law or another record still needs are refused, with the reason.`}
          action={(
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); router.push(`/settings/delete-centre?${new URLSearchParams({ kind: k.kind, ...(search.trim() ? { q: search.trim() } : {}) })}`); }}>
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label={`Search ${label}`} className="h-8 w-48" data-testid="dc-search" />
              <Button size="sm" variant="secondary" type="submit">Search</Button>
            </form>
          )}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          <span className="text-xs text-fg-muted" data-testid="dc-ticked">{ticked.size} ticked</span>
          <Button size="sm" variant="danger" disabled={!ticked.size || pending} loading={pending}
            data-delete={`${ticked.size} ${label} record${ticked.size === 1 ? '' : 's'}`} data-testid="dc-delete-ticked"
            onClick={() => run({ ids: [...ticked] })}>
            <Trash2 className="size-3.5" aria-hidden /> Delete ticked
          </Button>
          <Button size="sm" variant="ghost" className="text-danger" disabled={!list.total || pending}
            data-delete={`all ${Math.min(list.total, BULK_DELETE_MAX)} ${label} record${list.total === 1 ? '' : 's'}${q ? ` matching "${q}"` : ''}`} data-testid="dc-delete-all"
            onClick={() => run({ all: true })}>
            Delete all {list.total}{q ? ' found' : ''}
          </Button>
          {list.total > BULK_DELETE_MAX && <span className="text-xs text-fg-muted">At most {BULK_DELETE_MAX} at a time.</span>}
        </div>
        {list.items.length ? (
          <Table aria-label={k.label}>
            <THead>
              <TR>
                <TH className="w-10">
                  <input type="checkbox" aria-label="Tick every record on this page" checked={allOnPage} data-testid="dc-tick-page"
                    onChange={(e) => setTicked((s) => { const n = new Set(s); for (const i of list.items) { if (e.target.checked) n.add(i.id); else n.delete(i.id); } return n; })} />
                </TH>
                <TH>Name</TH><TH>Details</TH><TH>Created</TH><TH><span className="sr-only">Delete</span></TH>
              </TR>
            </THead>
            <TBody>
              {list.items.map((i) => (
                <TR key={i.id} data-testid="dc-row" data-id={i.id}>
                  <TD><input type="checkbox" aria-label={`Tick ${i.name}`} checked={ticked.has(i.id)} onChange={(e) => toggle(i.id, e.target.checked)} data-testid="dc-tick" /></TD>
                  <TD className="text-sm font-medium">{i.name}</TD>
                  <TD className="text-sm text-fg-muted">{i.detail}</TD>
                  <TD className="whitespace-nowrap text-xs text-fg-subtle">{i.createdAt?.slice(0, 10)}</TD>
                  <TD className="text-right">
                    <Button size="sm" variant="ghost" className="text-danger" disabled={pending} data-delete={`${label} ${i.name}`} data-testid="dc-delete-one" onClick={() => run({ ids: [i.id] })}>
                      <Trash2 className="size-3.5" aria-hidden /> Delete
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardBody><EmptyState title={q ? 'Nothing found' : 'Nothing left here'} description={q ? 'Try another search.' : `There are no ${label} records you can delete.`} /></CardBody>
        )}
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between px-4 py-2 text-sm">
            {list.page > 1 ? <Link href={base(list.page - 1)} className="text-accent hover:underline">Previous</Link> : <span />}
            <span className="text-fg-muted">Page {list.page} of {pages}</span>
            {list.page < pages ? <Link href={base(list.page + 1)} className="text-accent hover:underline">Next</Link> : <span />}
          </nav>
        )}
      </Card>
    </div>
  );
}
