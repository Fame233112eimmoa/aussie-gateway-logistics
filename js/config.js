/**
 * Site-wide configuration for Aussie Gateway Logistics.
 *
 * Brand details, contact information, Cloudinary settings and the
 * domain constants (states, hubs, status stages) all live here so they
 * can be changed in one place.
 */

/* ------------------------------------------------------------------
 * Brand and contact details
 * Placeholder values are marked. Replace them before going live.
 * ------------------------------------------------------------------ */
export const BRAND = {
  name: 'Aussie Gateway Logistics',
  shortName: 'AGL',
  legalName: 'Aussie Gateway Logistics Pty Ltd',
  wordmark: 'Aussie Gateway',
  wordmarkSub: 'Logistics',
  tagline: 'Sydney-based. Delivering worldwide.',

  // Placeholder: replace with the registered ABN.
  abn: '00 000 000 000',

  // Support line (+61 format).
  phone: '+61 480 894 297',

  // Support inbox.
  supportEmail: 'aussiegatewaylogistics@outlook.com',
  // WhatsApp chat link for the support number (wa.me takes digits only).
  whatsappUrl: 'https://wa.me/61480894297',

  supportHours: 'Monday to Friday, 8am to 6pm (Sydney time)',
};

/* ------------------------------------------------------------------
 * Cloudinary (package images)
 * Images are uploaded straight from the browser using an unsigned
 * upload preset. No API secret is ever used on the client.
 * ------------------------------------------------------------------ */
export const CLOUDINARY = {
  cloudName: 'q0vkwsnh',
  uploadPreset: 'agl_packages',
  maxFileSizeMb: 10,
};

/* ------------------------------------------------------------------
 * Localisation
 * ------------------------------------------------------------------ */
export const TIME_ZONE = 'Australia/Sydney';
export const LOCALE = 'en-AU';

export const AU_STATES = [
  { code: 'NSW', name: 'New South Wales' },
  { code: 'VIC', name: 'Victoria' },
  { code: 'QLD', name: 'Queensland' },
  { code: 'WA', name: 'Western Australia' },
  { code: 'SA', name: 'South Australia' },
  { code: 'TAS', name: 'Tasmania' },
  { code: 'ACT', name: 'Australian Capital Territory' },
  { code: 'NT', name: 'Northern Territory' },
];

/* ------------------------------------------------------------------
 * Network: eight Australian hubs plus international gateways.
 * Used for origin/destination, location quick-select and the homepage.
 * ------------------------------------------------------------------ */
export const HUBS = [
  { name: 'Sydney Hub', city: 'Sydney', state: 'NSW' },
  { name: 'Melbourne Hub', city: 'Melbourne', state: 'VIC' },
  { name: 'Brisbane Hub', city: 'Brisbane', state: 'QLD' },
  { name: 'Perth Hub', city: 'Perth', state: 'WA' },
  { name: 'Adelaide Hub', city: 'Adelaide', state: 'SA' },
  { name: 'Hobart Hub', city: 'Hobart', state: 'TAS' },
  { name: 'Darwin Hub', city: 'Darwin', state: 'NT' },
  { name: 'Canberra Hub', city: 'Canberra', state: 'ACT' },
];

// Germany is our busiest lane, so its gateways come first.
export const GERMANY_GATEWAYS = [
  { name: 'Frankfurt Gateway', city: 'Frankfurt', country: 'Germany', code: 'DE' },
  { name: 'Hamburg Gateway', city: 'Hamburg', country: 'Germany', code: 'DE' },
  { name: 'Munich Gateway', city: 'Munich', country: 'Germany', code: 'DE' },
  { name: 'Berlin Gateway', city: 'Berlin', country: 'Germany', code: 'DE' },
];

export const GATEWAYS = [
  ...GERMANY_GATEWAYS,
  { name: 'Auckland Gateway', city: 'Auckland', country: 'New Zealand', code: 'NZ' },
  { name: 'Singapore Gateway', city: 'Singapore', country: 'Singapore', code: 'SG' },
  { name: 'Hong Kong Gateway', city: 'Hong Kong', country: 'Hong Kong', code: 'HK' },
  { name: 'Tokyo Gateway', city: 'Tokyo', country: 'Japan', code: 'JP' },
  { name: 'Dubai Gateway', city: 'Dubai', country: 'United Arab Emirates', code: 'AE' },
  { name: 'London Gateway', city: 'London', country: 'United Kingdom', code: 'UK' },
  { name: 'Los Angeles Gateway', city: 'Los Angeles', country: 'United States', code: 'US' },
];

/** Every selectable location name (hubs first, then gateways). */
export const NETWORK_NAMES = [...HUBS, ...GATEWAYS].map((n) => n.name);

/* ------------------------------------------------------------------
 * Destination countries (Australia, then Germany; others alphabetical).
 * Australian addresses use the state dropdown and 4-digit postcode.
 * ------------------------------------------------------------------ */
export const HOME_COUNTRY = 'Australia';

/** Most shipments go here, so new shipments default to it. */
export const DEFAULT_DESTINATION_COUNTRY = 'Germany';
export const DEFAULT_DESTINATION = 'Frankfurt Gateway';

export const COUNTRIES = [
  'Australia',
  'Germany',
  'Canada', 'China', 'Fiji', 'France', 'Hong Kong', 'India', 'Indonesia',
  'Ireland', 'Italy', 'Japan', 'Malaysia', 'Netherlands', 'New Zealand',
  'Papua New Guinea', 'Philippines', 'Singapore', 'South Africa', 'South Korea',
  'Spain', 'Sweden', 'Switzerland', 'Taiwan', 'Thailand', 'United Arab Emirates',
  'United Kingdom', 'United States', 'Vietnam',
];

/* ------------------------------------------------------------------
 * Shipment status stages, in order. "On Hold" is an exception status
 * that can be applied at any point and sits outside the main flow.
 * ------------------------------------------------------------------ */
export const STATUS_STAGES = [
  'Order Created',
  'Picked Up',
  'In Transit',
  'Arrived at Facility',
  'Out for Delivery',
  'Delivered',
];

export const STATUS_ON_HOLD = 'On Hold';

export const ALL_STATUSES = [...STATUS_STAGES, STATUS_ON_HOLD];
