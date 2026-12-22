import type { EventSeed } from './seed.js';

// Fictional events in real cities and time zones. `startsAt` is UTC; the comment is venue local time.
// `sold` is the share of each tier already sold, so availability looks like a live box office.
export const DEMO_EVENTS: EventSeed[] = [
  {
    name: "New Year's Eve Countdown Live",
    venue: 'Brooklyn Pier Arena',
    city: 'New York, USA',
    timezone: 'America/New_York',
    startsAt: '2027-01-01T02:00:00Z', // Dec 31, 9:00 PM EST
    description: 'Ring in 2027 with three stages of live music, a confetti drop at midnight and the city skyline.',
    imageUrl: '/images/events/nye-new-york.jpg',
    quantities: { VIP: 100, FRONT_ROW: 200, GA: 2_000 },
    sold: { VIP: 0.97, FRONT_ROW: 0.9, GA: 0.75 },
  },
  {
    name: 'Neon Harbour NYE Festival',
    venue: 'Harbourside Arena',
    city: 'Sydney, Australia',
    timezone: 'Australia/Sydney',
    startsAt: '2026-12-31T09:00:00Z', // Dec 31, 8:00 PM AEDT
    description: 'One of the first New Year parties on the planet: electronic acts, lasers and harbour fireworks.',
    imageUrl: '/images/events/nye-sydney.jpg',
    quantities: { VIP: 100, FRONT_ROW: 200, GA: 3_000 },
    sold: { VIP: 0.8, FRONT_ROW: 0.7, GA: 0.6 },
  },
  {
    name: 'Tokyo Lights: New Year Live',
    venue: 'Shibuya Dome Hall',
    city: 'Tokyo, Japan',
    timezone: 'Asia/Tokyo',
    startsAt: '2026-12-31T13:00:00Z', // Dec 31, 10:00 PM JST
    description: 'J-pop and rock headliners count down to the New Year under a full light show.',
    imageUrl: '/images/events/nye-tokyo.jpg',
    quantities: { VIP: 80, FRONT_ROW: 150, GA: 1_500 },
    sold: { VIP: 0.5, FRONT_ROW: 0.4, GA: 0.3 },
  },
  {
    name: 'Midnight Sparks NYE Rooftop',
    venue: 'Skyline Terrace',
    city: 'London, UK',
    timezone: 'Europe/London',
    startsAt: '2026-12-31T21:00:00Z', // Dec 31, 9:00 PM GMT
    description: 'DJs, sparklers and a view of the midnight fireworks over the Thames.',
    imageUrl: '/images/events/nye-london.jpg',
    quantities: { VIP: 50, FRONT_ROW: 100, GA: 800 },
    sold: { VIP: 0.6, FRONT_ROW: 0.5, GA: 0.4 },
  },
  {
    name: 'Blue Note Nights',
    venue: 'Riverside Jazz Club',
    city: 'London, UK',
    timezone: 'Europe/London',
    startsAt: '2027-01-16T20:00:00Z', // Jan 16, 8:00 PM GMT
    description: 'An intimate evening of modern jazz with a five-piece band and late-night jam session.',
    imageUrl: '/images/events/blue-note-london.jpg',
    quantities: { VIP: 30, FRONT_ROW: 60, GA: 200 },
    sold: { VIP: 0.4, FRONT_ROW: 0.3, GA: 0.2 },
  },
  {
    name: 'Golden Hour Unplugged',
    venue: 'Sunset Strip Theatre',
    city: 'Los Angeles, USA',
    timezone: 'America/Los_Angeles',
    startsAt: '2027-01-24T03:30:00Z', // Jan 23, 7:30 PM PST
    description: 'Acoustic sets from singer-songwriters in a small theatre. Seated tiers sold out fast.',
    imageUrl: '/images/events/golden-hour-la.jpg',
    quantities: { VIP: 20, FRONT_ROW: 40, GA: 300 },
    sold: { VIP: 1, FRONT_ROW: 1, GA: 0.9 },
  },
  {
    name: 'Electric Dreams Carnival',
    venue: 'Beira-Mar Arena',
    city: 'Rio de Janeiro, Brazil',
    timezone: 'America/Sao_Paulo',
    startsAt: '2027-02-07T01:00:00Z', // Feb 6, 10:00 PM BRT
    description: 'A carnival-week night of samba-house and electronic music until sunrise.',
    imageUrl: '/images/events/electric-dreams-rio.jpg',
    quantities: { VIP: 100, FRONT_ROW: 200, GA: 2_500 },
    sold: { VIP: 0.5, FRONT_ROW: 0.5, GA: 0.4 },
  },
  {
    name: 'Himalayan Rock Fest',
    venue: 'Valley Open Air Stage',
    city: 'Kathmandu, Nepal',
    timezone: 'Asia/Kathmandu',
    startsAt: '2027-02-20T11:15:00Z', // Feb 20, 5:00 PM NPT
    description: 'Rock bands from across South Asia play an open-air evening with mountain views.',
    imageUrl: '/images/events/himalayan-rock-kathmandu.jpg',
    quantities: { VIP: 50, FRONT_ROW: 100, GA: 1_000 },
    sold: { VIP: 0.2, FRONT_ROW: 0.1, GA: 0.1 },
  },
  {
    name: 'Symphony Under the Stars',
    venue: 'Philharmonic Garden',
    city: 'Berlin, Germany',
    timezone: 'Europe/Berlin',
    startsAt: '2027-03-06T18:30:00Z', // Mar 6, 7:30 PM CET
    description: 'A full orchestra plays film scores and classical favourites in a lantern-lit garden.',
    imageUrl: '/images/events/symphony-berlin.jpg',
    quantities: { VIP: 60, FRONT_ROW: 120, GA: 600 },
    sold: { VIP: 0.3, FRONT_ROW: 0.2, GA: 0.1 },
  },
];
