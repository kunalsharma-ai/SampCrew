import { PageLoader } from '@crew/ui';

/**
 * Shown the moment a page is opened, inside the menu and top bar that stay in place, while its data loads (issue #89
 * point 16): a click answers at once instead of waiting on the server with the old page still showing. The answer is
 * the animated SampCrew logo, the same at every level; it waits 350 ms before showing, so quick pages never flash it.
 */
export default function Loading() {
  return <PageLoader label="Loading" />;
}
