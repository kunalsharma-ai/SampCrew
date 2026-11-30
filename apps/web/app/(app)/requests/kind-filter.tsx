'use client';
import { Select } from '@crew/ui';
import { useRouter } from 'next/navigation';

/** Filters the Requests list by type (leave, work from home ...), keeping the status tab. */
export function KindFilter({ kinds, value, status }: { kinds: { value: string; label: string }[]; value: string; status: string }) {
  const router = useRouter();
  return (
    <div className="w-44">
    <Select
      aria-label="Request type"
      data-testid="request-kind-filter"
      value={value}
      className="h-8 text-[0.8125rem]"
      onChange={(e) => {
        const q = new URLSearchParams();
        if (status) q.set('status', status);
        if (e.target.value) q.set('kind', e.target.value);
        router.push(q.size ? `/requests?${q}` : '/requests');
      }}
    >
      <option value="">All types</option>
      {kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
    </Select>
    </div>
  );
}
