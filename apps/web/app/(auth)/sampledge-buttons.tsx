import type { SampledgeOffer } from '@/lib/sampledge';

const look = 'inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-fg shadow-card transition hover:border-accent hover:bg-accent-subtle/40';

/** "Continue with Sampledge account", one account for every Samp application. Plain links: nothing may load them ahead. */
export function SampledgeButtons({ offer, next, invitation }: { offer: SampledgeOffer; next?: string; invitation?: string }) {
  const href = (provider?: string) => `/sso/sampledge?${new URLSearchParams({ ...(next && next !== '/' ? { return: next } : {}), ...(invitation ? { invitation } : {}), ...(provider ? { provider } : {}) })}`;
  return (
    <div className="flex flex-col gap-2">
      <a href={href()} className={look} data-testid="sampledge-sign-in">Continue with Sampledge account</a>
      {offer.buttons.map((b) => <a key={b.id} href={href(b.id)} className={look}>Continue with {b.name}</a>)}
    </div>
  );
}
