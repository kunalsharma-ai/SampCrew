import { PageLoader } from '@crew/ui';

/**
 * Shown the moment a Console page is opened, inside the menu that stays in place, while its data loads: the animated
 * SampCrew logo, the same one the Web Portal shows. It waits 350 ms before showing, so quick pages never flash it.
 */
export default function Loading() {
  return <PageLoader label="Loading" />;
}
