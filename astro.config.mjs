// Astro settings for the ASTRA Workshop website.
//
// The site lives at https://astraworkshop.org/. The GitHub Pages workflow
// (.github/workflows/deploy.yml) passes in the address GitHub reports (SITE_URL) and
// the folder the site lives in (BASE_PATH), so the build always matches the
// Pages settings. The values below are used for local previews.
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const base = process.env.BASE_PATH ?? '';

export default defineConfig({
  site: process.env.SITE_URL || 'https://astraworkshop.org',
  base: base || '/',
  // Page addresses end in a slash: /about/, /2027/registration/
  trailingSlash: 'always',
  // Builds sitemap-index.xml, the list of pages search engines read.
  // The 404 page and the private speaker portal are left out.
  integrations: [sitemap({ filter: (page) => !page.includes('/404') && !page.includes('/portal/') })],
});
