/** Whether a link (a notice's) is about the page open now: the same page, or one under or above it. */
export function linkIsHere(link: string | null | undefined, pathname: string): boolean {
  if (!link) return false;
  const here = pathname.replace(/\/$/, '') || '/';
  const there = link.split(/[?#]/)[0]!.replace(/\/$/, '') || '/';
  if (here === '/' || there === '/') return here === there;
  return there === here || there.startsWith(`${here}/`) || here.startsWith(`${there}/`);
}
