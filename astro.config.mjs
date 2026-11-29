// Astro settings for the ASTRA Workshop website.
//
// The GitHub Pages workflow (.github/workflows/deploy.yml) passes in the site address
// (SITE_URL) and the folder the site lives in (BASE_PATH). Today that is
// https://tyler-barr4.github.io/ASTRA.github.io/. When the site moves to its own domain,
// GitHub reports the new address and an empty folder, so nothing here needs to change.
import { defineConfig } from 'astro/config';

const base = process.env.BASE_PATH ?? '/ASTRA.github.io';

export default defineConfig({
  site: process.env.SITE_URL || 'https://tyler-barr4.github.io',
  base: base || '/',
  // Page addresses end in a slash: /about/, /2027/registration/
  trailingSlash: 'always',
});
