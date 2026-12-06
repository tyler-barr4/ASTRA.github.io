/* =============================================================================
   Site data
   Reads src/data/site.yaml and every file in src/data/editions/, checks them,
   and gives the pages tidy values to show. Nothing here needs editing to update
   the site's content: change the .yaml files instead.
   ============================================================================= */

import { parse } from 'yaml';
import siteText from '../data/site.yaml?raw';

const editionTexts = import.meta.glob('../data/editions/*.yaml', {
  query: '?raw',
  import: 'default',
  eager: true,
});

// Programs published from the yearly Google Sheet ("Publish working/final program"): one file per year,
// with the speakers' photos in src/assets/speakers/<year>/. Never edited by hand.
const programFiles = import.meta.glob('../data/program/*.json', { eager: true, import: 'default' });
const speakerPhotos = import.meta.glob('../assets/speakers/*/*.{jpg,jpeg,png,webp}', { eager: true, import: 'default' });

/* ---- Links ------------------------------------------------------------------
   Links to the site's own pages and files are written with link('about/')
   instead of '/about/', so they still work if the site is ever served from a
   folder (as it was on tyler-barr4.github.io/ASTRA.github.io/). */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export function link(path = '') {
  if (!path) return BASE + '/';
  if (/^(https?:|mailto:|tel:|#)/.test(path)) return path;
  return BASE + '/' + String(path).replace(/^\//, '');
}

/* ---- Photos and logos ----------------------------------------------------------
   site.yaml names a file ("di-wu.jpg"); the file lives in src/assets/people/ or
   src/assets/labs/, where the build resizes and compresses it. */
const peoplePhotos = import.meta.glob('../assets/people/*.{jpg,jpeg,png,webp}', { eager: true, import: 'default' });
const labLogos = import.meta.glob('../assets/labs/*.{jpg,jpeg,png,webp}', { eager: true, import: 'default' });

export function photoOf(file) {
  if (!file) return undefined;
  const image = peoplePhotos[`../assets/people/${file}`];
  if (!image) fail('src/data/site.yaml', `the photo "${file}" is not in src/assets/people/.`);
  return image;
}

export function logoOf(file) {
  if (!file) return undefined;
  const image = labLogos[`../assets/labs/${file}`];
  if (!image) fail('src/data/site.yaml', `the logo "${file}" is not in src/assets/labs/.`);
  return image;
}

/* ---- Small helpers ----------------------------------------------------------- */
const text = (value) => (value === undefined || value === null ? '' : String(value).trim());
const list = (value) => (Array.isArray(value) ? value : []);

export function initials(name) {
  return text(name)
    .replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '')
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function fail(file, message) {
  throw new Error(`\n\n  Problem in ${file}: ${message}\n`);
}

function readYaml(file, source) {
  try {
    return parse(source) ?? {};
  } catch (error) {
    fail(file, `the file could not be read. ${error.message}\n  Check the indentation and quotes near that line.`);
  }
}

/* ---- Site-wide information ---------------------------------------------------- */
const rawSite = readYaml('src/data/site.yaml', siteText);

export const site = {
  name: text(rawSite.name) || 'ASTRA Workshop',
  themes: list(rawSite.themes).map(text),
  description: text(rawSite.description),
  university: text(rawSite.university),
  city: text(rawSite.city),
  announcement: {
    bold: text(rawSite.announcement?.bold),
    text: text(rawSite.announcement?.text),
    link: text(rawSite.announcement?.link),
  },
  linkedin: text(rawSite.linkedin),
  youtube: text(rawSite.youtube),
  mission: text(rawSite.mission),
  missionMore: text(rawSite.mission_more),
  why: list(rawSite.why).map(text).filter(Boolean),
  audience: list(rawSite.audience).map(text),
  themeAreas: list(rawSite.theme_areas).map((area) => ({
    name: text(area.name),
    items: list(area.items).map(text).filter(Boolean),
  })),
  topics: list(rawSite.topics).map(text),
  hostsIntro: text(rawSite.hosts_intro),
  hosts: list(rawSite.hosts).map((host) => ({
    name: text(host.name),
    fullName: text(host.full_name),
    lead: text(host.lead),
    logo: text(host.logo),
    description: text(host.description),
    website: text(host.website),
    linkedin: text(host.linkedin),
  })),
  organizers: list(rawSite.organizers).map((person) => ({
    name: text(person.name),
    role: text(person.role),
    title: text(person.title),
    photo: text(person.photo),
    linkedin: text(person.linkedin),
    email: text(person.email),
    contactFor: text(person.contact_for),
    bio: list(person.bio).map(text).filter(Boolean),
    initials: initials(person.name),
  })),
  formsEndpoint: text(rawSite.forms?.endpoint),
  analyticsToken: text(rawSite.analytics?.cloudflare_token),
};

// Organizers with an email address are the site's contacts.
export const contacts = site.organizers.filter((person) => person.email);
export const contactEmails = contacts.map((person) => person.email);

// "XDLab and SRGE Lab"
export const hostNames = joinNames(site.hosts.map((host) => host.name));

export function joinNames(names) {
  const items = names.filter(Boolean);
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/* ---- Workshop years ----------------------------------------------------------- */
function sponsorGroups(groups) {
  return list(groups).map((group) => ({
    group: text(group.group),
    names: list(group.names).map((entry) =>
      typeof entry === 'string'
        ? { name: entry, website: '', logo: '' }
        : { name: text(entry.name), website: text(entry.website), logo: text(entry.logo) },
    ),
  }));
}

/* A program published from the Sheet, in the same shape as one written in an edition file,
   plus the speakers' photos and bios, panels and posters. Undefined when there is none. */
function publishedProgram(year) {
  const raw = programFiles[`../data/program/${year}.json`];
  if (!raw || list(raw.days).length === 0) return undefined;
  const speakers = list(raw.speakers).map((person) => ({
    id: text(person.id),
    name: text(person.name),
    org: text(person.org),
    role: text(person.role),
    talk: text(person.talk),
    bio: text(person.bio).split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean),
    photo: person.photo ? speakerPhotos[`../assets/speakers/${year}/${text(person.photo)}`] : undefined,
    initials: initials(person.name),
  }));
  const withCard = new Set(speakers.map((person) => person.id));
  const people = (entries) => list(entries).map((entry) => ({
    name: text(entry.name),
    org: text(entry.org),
    speaker: withCard.has(text(entry.speaker)) ? text(entry.speaker) : '',
  }));
  const days = list(raw.days).map((day, index) => ({
    button: `Day ${index + 1}`,
    title: text(day.title),
    theme: text(day.theme),
    sessions: list(day.sessions).map((session) => {
      const who = people(session.people);
      return {
        time: text(session.time),
        title: text(session.title),
        kind: text(session.kind) || 'Session',
        people: who,
        who: who.map((person) => (person.org ? `${person.name}, ${person.org}` : person.name)).join(' · '),
        moderator: text(session.moderator),
        room: text(session.room),
      };
    }),
  }));
  // "working" until the organizers publish the final program
  const stage = text(raw.stage) === 'final' ? 'final' : 'working';
  return {
    program: { status: stage === 'final' ? 'Final program' : 'Working program', stage, timezone: text(raw.timezone), days },
    speakers,
    panels: days.flatMap((day) => day.sessions)
      .filter((session) => session.kind === 'Panel' && session.people.length > 0)
      .map((session) => ({
        label: '',
        title: session.title,
        panelists: session.people.map((person) => ({ name: person.name, org: person.org, speaker: person.speaker })),
        people: '',
        moderator: session.moderator,
      })),
    posters: list(raw.posters).map((poster) => ({ name: text(poster.name), org: text(poster.org), title: text(poster.title) })),
  };
}

function readEdition(path, source) {
  const file = 'src/data/editions/' + path.split('/').pop();
  const raw = readYaml(file, source);
  const year = Number(raw.year);
  if (!Number.isInteger(year)) fail(file, 'the "year:" line is missing or is not a year.');
  const status = text(raw.status).toLowerCase();
  if (status !== 'upcoming' && status !== 'past') fail(file, '"status:" must be upcoming or past.');

  const abstracts = raw.abstracts ?? {};
  const registration = raw.registration ?? {};
  const published = publishedProgram(year);

  return {
    year,
    status,
    file,
    name: `ASTRA ${year}`,
    stage: text(raw.stage),
    summary: text(raw.summary),
    shortDates: text(raw.short_dates),
    shortLocation: text(raw.short_location),
    themeLine: text(raw.theme_line),
    dates: text(raw.dates) || 'To be announced',
    startDate: text(raw.start_date),
    endDate: text(raw.end_date),
    venue: text(raw.venue) || 'To be announced',
    location: text(raw.location),
    hostedBy: text(raw.hosted_by),
    stats: list(raw.stats).map((stat) => ({ value: text(stat.value), label: text(stat.label) })),
    cardTitle: text(raw.card_title),
    cardText: text(raw.card_text),
    recap: text(raw.recap),
    photos: list(raw.photos).map((photo) => ({ file: text(photo.file), alt: text(photo.alt) })),
    keyDates: list(raw.key_dates).map((row) => ({ milestone: text(row.milestone), date: text(row.date) || 'To be announced' })),

    abstracts: {
      open: abstracts.open === true,
      status: text(abstracts.status) || 'Not yet open',
      notice: text(abstracts.notice),
      noticeDetail: text(abstracts.notice_detail),
      wordLimit: text(abstracts.word_limit),
      dates: list(abstracts.dates).map((row) => ({ label: text(row.label), date: text(row.date) || 'To be announced' })),
      topics: list(abstracts.topics).map(text).filter(Boolean),
    },

    registration: {
      status: text(registration.status) || 'Not yet open',
      notice: text(registration.notice),
      noticeDetail: text(registration.notice_detail),
      passes: list(registration.passes).map((pass) => ({
        name: text(pass.name),
        who: text(pass.who),
        price: text(pass.price) || 'To be announced',
      })),
      ratesNote: text(registration.rates_note),
      checkoutEmbed: text(registration.checkout_embed),
    },

    programPublished: Boolean(published),
    program: published?.program ?? {
      status: text(raw.program?.status) || 'To be announced',
      stage: '',
      timezone: text(raw.program?.timezone),
      days: list(raw.program?.days).map((day) => ({
        button: text(day.button),
        title: text(day.title),
        theme: text(day.theme),
        sessions: list(day.sessions).map((session) => {
          const kind = text(session.kind) || 'Session';
          return {
            time: text(session.time),
            title: text(session.title),
            who: text(session.who),
            moderator: text(session.moderator),
            room: text(session.room),
            people: [],
            kind,
          };
        }),
      })),
    },

    speakers: published?.speakers ?? list(raw.speakers).map((person) => ({
      name: text(person.name),
      org: text(person.org),
      talk: text(person.talk),
      photo: text(person.photo),
      initials: initials(person.name),
    })),
    posters: published?.posters ?? [],
    panels: published?.panels ?? list(raw.panels).map((panel) => ({
      label: text(panel.label),
      title: text(panel.title),
      // Each panelist is "Name, Organization"
      panelists: list(panel.panelists).map((entry) => {
        const [name, ...org] = text(entry).split(',');
        return { name: name.trim(), org: org.join(',').trim() };
      }),
      people: text(panel.people),
      moderator: text(panel.moderator),
    })),
    news: list(raw.news).map((story) => ({
      title: text(story.title),
      source: text(story.source),
      date: text(story.date),
      url: text(story.url),
      summary: text(story.summary),
    })).filter((story) => story.title && story.url),
    recordingsNote: text(raw.recordings_note),
    recordings: list(raw.recordings).map((video) => ({ title: text(video.title), youtube: text(video.youtube) })),
    sponsors: sponsorGroups(raw.sponsors),

    sponsorship: {
      status: text(raw.sponsorship?.status) || 'Packages in preparation',
      headline: text(raw.sponsorship?.headline),
      packet: text(raw.sponsorship?.packet),
    },

    // Page addresses for this year
    urls:
      status === 'upcoming'
        ? {
            home: link(`${year}/`),
            abstracts: link(`${year}/call-for-abstracts/`),
            registration: link(`${year}/registration/`),
            program: published ? link(`${year}/program/`) : '',
          }
        : { home: link(`past-workshops/${year}/`) },
  };
}

export const editions = Object.entries(editionTexts)
  .map(([path, source]) => readEdition(path, source))
  .sort((a, b) => b.year - a.year);

const upcomingList = editions.filter((edition) => edition.status === 'upcoming');
if (upcomingList.length !== 1) {
  fail(
    'src/data/editions/',
    `exactly one workshop year must have "status: upcoming" (found ${upcomingList.length}).`,
  );
}

/** The next workshop */
export const upcoming = upcomingList[0];
/** Past workshops, newest first */
export const pastEditions = editions.filter((edition) => edition.status === 'past');
/** The most recent past workshop, or undefined before the first one */
export const latestPast = pastEditions[0];

/** "Oct 8–9 · Daytona Beach, FL" */
export function shortWhenWhere(edition, withYear = false) {
  const when = edition.shortDates ? edition.shortDates + (withYear ? `, ${edition.year}` : '') : '';
  return [when, edition.shortLocation].filter(Boolean).join(' · ');
}

/** Address for the announcement bar: a page of this site or a full web address */
export const announcementHref = site.announcement.link ? link(site.announcement.link) : '';

/* ---- Search engine labels (structured data) -----------------------------------
   Hidden labels that tell Google what the site and each workshop are. A workshop
   only gets one once its start_date and end_date are filled in. */
export function siteLabel(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: site.name,
    url: siteUrl,
    logo: new URL(link('icon-192.png'), siteUrl).href,
    description: site.description,
    sameAs: [site.linkedin, site.youtube].filter(Boolean),
  };
}

export function eventLabel(edition, pageUrl) {
  if (!edition.startDate || !edition.endDate) return undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: edition.name,
    description: edition.summary || site.description,
    startDate: edition.startDate,
    endDate: edition.endDate,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    url: pageUrl,
    location: {
      '@type': 'Place',
      name: edition.venue,
      address: edition.location || site.city,
    },
    organizer: { '@type': 'Organization', name: site.name, url: new URL(link(), pageUrl).href },
  };
}
