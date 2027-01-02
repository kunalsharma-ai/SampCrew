import type { MetadataRoute } from 'next';

/** The Console is restricted to the SampCrew team: search engines are asked to stay out of all of it. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
