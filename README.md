# ASTRA Workshop Website

Website for the ASTRA Workshop series (AI, Space Technology, Robotics and
Sustainability), hosted by XDLab and SRGE Lab at Embry-Riddle Aeronautical
University in Daytona Beach, Florida.

Live site: https://astraworkshop.org/

**Updating the content?** Start with [HOW-TO-UPDATE.md](HOW-TO-UPDATE.md).
Most changes are a few lines in one text file and can be made right on GitHub.

## Pages

| Page | Address | Filled from |
| --- | --- | --- |
| Home | `/` | `site.yaml`, the upcoming year and the latest past year |
| About | `/about/` | `site.yaml` |
| ASTRA 2027 Overview | `/2027/` | `editions/2027.yaml`, with `details/2027.json` from the Sheet's "Publish event details" on top |
| Call for Abstracts | `/2027/call-for-abstracts/` | the same |
| Registration | `/2027/registration/` | the same |
| Program | `/2027/program/` | `program/2027.json`, written by the Google Sheet's "Publish working program" or "Publish final program" (the page appears after the first publish) |
| Sponsorship | `/sponsorship/` | `editions/2027.yaml` and past years' sponsors |
| Past Workshops | `/past-workshops/` | every file with `status: past` |
| ASTRA 2026 Archive | `/past-workshops/2026/` | `editions/2026.yaml`, plus `archive/<year>.json` from the Sheet's "Publish recordings and photos" for later years |
| Contact | `/contact/` | `site.yaml` |

The year pages are made from the data files, so adding `2028.yaml` adds the
2028 pages and menus without touching any page code.

## Where things are

```
src/data/site.yaml          names, workshop email, hosts, topics, announcement bar, forms
src/data/editions/*.yaml    one file per workshop year
src/data/program/           programs published from the yearly Google Sheet (not edited by hand)
src/data/details/           event details published from the Sheet's Website tab (not edited by hand)
src/data/archive/           recordings and photo list published from the Sheet (not edited by hand)
src/data/templates/         how a new workshop year's file starts (used by the Sheet's Archive box)
public/                     images and files served as they are (photos, logos, PDFs)
src/assets/                 ASTRA logos, organizer portraits, lab logos, speakers' and event photos from the Sheet
src/pages/                  one file per page
src/components/             header, footer, forms and other shared pieces
src/styles/astra.css        all of the styling
src/scripts/                menus, tabs, form checks, orbit animation
google-apps-script/         Google script behind the forms and the speaker portal
.github/workflows/          builds and publishes the site on every push to main
```

## Publishing

Every push to `main` builds the site and publishes it with GitHub Pages
(the "Deploy website" workflow in the Actions tab). A change is usually live
one to two minutes after it is committed.

One-time setup: in the repository's **Settings > Pages**, set
**Build and deployment > Source** to **GitHub Actions**.
The custom domain (`astraworkshop.org`) is saved on the same page, with
**Enforce HTTPS** ticked.

## Working on it locally

Needs [Node.js](https://nodejs.org/) 22.12 or newer.

```sh
npm install        # once
npm run dev        # live preview at http://localhost:4321/
npm run build      # builds the site into dist/
npm run preview    # serves the built site
```

The site is built with [Astro](https://astro.build/). There is no database or
server: the build turns the data files into plain HTML pages.

## Forms

The Contact, Sponsorship and Abstracts forms check their fields on the page.
Until the Google script is connected, a completed form opens the visitor's
email app with the message filled in and addressed to the organizers. Once it
is connected, entries go to that year's Google Sheet, and accepted speakers get
a private portal (`/portal/`) for their headshot, bio and files. See
[google-apps-script/README.md](google-apps-script/README.md).
