/**
 * Countries for Clinic outreach (owner, 21 Dec 2026: "make clinic outreach go beyond Nigeria").
 * Shared by Admin › Clinic outreach and convex/outreach.ts + convex/outreachSend.ts.
 *
 *  - Each country has its time zone, so emails reach a clinic in its own working hours. Countries
 *    with several zones (US, Canada, Australia) list them, and known cities pick theirs.
 *  - City suggestions for the search box, and the words clinics there use ("physical therapy" in
 *    the US and the Philippines, "physiotherapy" elsewhere).
 *  - A country that isn't listed can still be typed; the team then chooses its time zone.
 *  - Nigeria is home: an empty country means Nigeria (clinics found before this was added).
 */

export type OutreachZone = { label: string; timeZone: string };
export type OutreachCity = { name: string; timeZone?: string };
export type OutreachCountry = {
  /** ISO 3166-1 alpha-2: Google Maps searches are biased to it */
  code: string;
  name: string;
  /** The main time zone (IANA): the only one, or the most populous */
  timeZone: string;
  /** Countries with several time zones: the ones to choose from */
  zones?: OutreachZone[];
  cities: OutreachCity[];
  /** Other ways the team may type it */
  aliases?: string[];
  /** "physical therapy" where clinics say that */
  physicalTherapy?: boolean;
  region: "Africa" | "Europe" | "Americas" | "Middle East" | "Asia and Pacific";
};

export const HOME_COUNTRY = "Nigeria";
export const LAGOS_ZONE = "Africa/Lagos";

const cities = (...names: string[]): OutreachCity[] => names.map((name) => ({ name }));

const US_ZONES: OutreachZone[] = [
  { label: "Eastern (New York)", timeZone: "America/New_York" },
  { label: "Central (Chicago)", timeZone: "America/Chicago" },
  { label: "Mountain (Denver)", timeZone: "America/Denver" },
  { label: "Arizona (Phoenix)", timeZone: "America/Phoenix" },
  { label: "Pacific (Los Angeles)", timeZone: "America/Los_Angeles" },
  { label: "Alaska", timeZone: "America/Anchorage" },
  { label: "Hawaii", timeZone: "Pacific/Honolulu" },
];
const CA_ZONES: OutreachZone[] = [
  { label: "Eastern (Toronto)", timeZone: "America/Toronto" },
  { label: "Central (Winnipeg)", timeZone: "America/Winnipeg" },
  { label: "Saskatchewan (Regina)", timeZone: "America/Regina" },
  { label: "Mountain (Calgary)", timeZone: "America/Edmonton" },
  { label: "Pacific (Vancouver)", timeZone: "America/Vancouver" },
  { label: "Atlantic (Halifax)", timeZone: "America/Halifax" },
  { label: "Newfoundland (St. John's)", timeZone: "America/St_Johns" },
];
const AU_ZONES: OutreachZone[] = [
  { label: "Sydney, Melbourne, Canberra", timeZone: "Australia/Sydney" },
  { label: "Brisbane (Queensland)", timeZone: "Australia/Brisbane" },
  { label: "Adelaide", timeZone: "Australia/Adelaide" },
  { label: "Darwin", timeZone: "Australia/Darwin" },
  { label: "Perth", timeZone: "Australia/Perth" },
  { label: "Hobart (Tasmania)", timeZone: "Australia/Hobart" },
];

export const OUTREACH_COUNTRIES: OutreachCountry[] = [
  // Africa
  {
    code: "NG",
    name: "Nigeria",
    timeZone: LAGOS_ZONE,
    region: "Africa",
    aliases: ["nig"],
    cities: cities(
      "Lagos", "Abuja", "Ibadan", "Port Harcourt", "Kano", "Benin City", "Enugu", "Abeokuta", "Kaduna", "Jos",
      "Ilorin", "Owerri", "Uyo", "Calabar", "Warri", "Akure", "Osogbo", "Asaba", "Onitsha"
    ),
  },
  { code: "GH", name: "Ghana", timeZone: "Africa/Accra", region: "Africa", cities: cities("Accra", "Kumasi", "Tema", "Takoradi", "Cape Coast", "Tamale") },
  { code: "KE", name: "Kenya", timeZone: "Africa/Nairobi", region: "Africa", cities: cities("Nairobi", "Mombasa", "Kisumu", "Nakuru", "Eldoret") },
  {
    code: "ZA",
    name: "South Africa",
    timeZone: "Africa/Johannesburg",
    region: "Africa",
    cities: cities("Johannesburg", "Cape Town", "Durban", "Pretoria", "Gqeberha", "Bloemfontein", "Sandton"),
  },
  { code: "UG", name: "Uganda", timeZone: "Africa/Kampala", region: "Africa", cities: cities("Kampala", "Entebbe", "Mbarara", "Gulu") },
  { code: "RW", name: "Rwanda", timeZone: "Africa/Kigali", region: "Africa", cities: cities("Kigali") },
  { code: "TZ", name: "Tanzania", timeZone: "Africa/Dar_es_Salaam", region: "Africa", cities: cities("Dar es Salaam", "Arusha", "Dodoma", "Mwanza", "Zanzibar") },
  { code: "ZM", name: "Zambia", timeZone: "Africa/Lusaka", region: "Africa", cities: cities("Lusaka", "Ndola", "Kitwe") },
  { code: "ZW", name: "Zimbabwe", timeZone: "Africa/Harare", region: "Africa", cities: cities("Harare", "Bulawayo") },
  { code: "BW", name: "Botswana", timeZone: "Africa/Gaborone", region: "Africa", cities: cities("Gaborone", "Francistown") },
  { code: "NA", name: "Namibia", timeZone: "Africa/Windhoek", region: "Africa", cities: cities("Windhoek", "Swakopmund") },
  { code: "MW", name: "Malawi", timeZone: "Africa/Blantyre", region: "Africa", cities: cities("Lilongwe", "Blantyre") },
  { code: "ET", name: "Ethiopia", timeZone: "Africa/Addis_Ababa", region: "Africa", cities: cities("Addis Ababa") },
  { code: "CM", name: "Cameroon", timeZone: "Africa/Douala", region: "Africa", cities: cities("Douala", "Yaoundé", "Buea", "Bamenda") },
  { code: "SL", name: "Sierra Leone", timeZone: "Africa/Freetown", region: "Africa", cities: cities("Freetown") },
  { code: "LR", name: "Liberia", timeZone: "Africa/Monrovia", region: "Africa", cities: cities("Monrovia") },
  { code: "GM", name: "The Gambia", timeZone: "Africa/Banjul", region: "Africa", aliases: ["gambia"], cities: cities("Serrekunda", "Banjul") },
  // Europe
  {
    code: "GB",
    name: "United Kingdom",
    timeZone: "Europe/London",
    region: "Europe",
    aliases: ["uk", "u.k.", "great britain", "britain", "england", "scotland", "wales", "northern ireland"],
    cities: cities(
      "London", "Manchester", "Birmingham", "Leeds", "Glasgow", "Edinburgh", "Liverpool", "Bristol", "Leicester",
      "Nottingham", "Sheffield", "Cardiff", "Belfast", "Newcastle upon Tyne"
    ),
  },
  { code: "IE", name: "Ireland", timeZone: "Europe/Dublin", region: "Europe", cities: cities("Dublin", "Cork", "Galway", "Limerick") },
  // Americas
  {
    code: "US",
    name: "United States",
    timeZone: "America/New_York",
    zones: US_ZONES,
    region: "Americas",
    physicalTherapy: true,
    aliases: ["usa", "us", "u.s.", "u.s.a.", "united states of america", "america"],
    cities: [
      { name: "New York", timeZone: "America/New_York" },
      { name: "Houston", timeZone: "America/Chicago" },
      { name: "Atlanta", timeZone: "America/New_York" },
      { name: "Chicago", timeZone: "America/Chicago" },
      { name: "Dallas", timeZone: "America/Chicago" },
      { name: "Washington", timeZone: "America/New_York" },
      { name: "Los Angeles", timeZone: "America/Los_Angeles" },
      { name: "Miami", timeZone: "America/New_York" },
      { name: "Philadelphia", timeZone: "America/New_York" },
      { name: "Boston", timeZone: "America/New_York" },
      { name: "Baltimore", timeZone: "America/New_York" },
      { name: "Charlotte", timeZone: "America/New_York" },
      { name: "Austin", timeZone: "America/Chicago" },
      { name: "Minneapolis", timeZone: "America/Chicago" },
      { name: "Denver", timeZone: "America/Denver" },
      { name: "Phoenix", timeZone: "America/Phoenix" },
      { name: "Las Vegas", timeZone: "America/Los_Angeles" },
      { name: "San Francisco", timeZone: "America/Los_Angeles" },
      { name: "San Diego", timeZone: "America/Los_Angeles" },
      { name: "Seattle", timeZone: "America/Los_Angeles" },
    ],
  },
  {
    code: "CA",
    name: "Canada",
    timeZone: "America/Toronto",
    zones: CA_ZONES,
    region: "Americas",
    cities: [
      { name: "Toronto", timeZone: "America/Toronto" },
      { name: "Mississauga", timeZone: "America/Toronto" },
      { name: "Brampton", timeZone: "America/Toronto" },
      { name: "Ottawa", timeZone: "America/Toronto" },
      { name: "Hamilton", timeZone: "America/Toronto" },
      { name: "Montreal", timeZone: "America/Toronto" },
      { name: "Winnipeg", timeZone: "America/Winnipeg" },
      { name: "Regina", timeZone: "America/Regina" },
      { name: "Saskatoon", timeZone: "America/Regina" },
      { name: "Calgary", timeZone: "America/Edmonton" },
      { name: "Edmonton", timeZone: "America/Edmonton" },
      { name: "Vancouver", timeZone: "America/Vancouver" },
      { name: "Surrey", timeZone: "America/Vancouver" },
      { name: "Halifax", timeZone: "America/Halifax" },
    ],
  },
  { code: "JM", name: "Jamaica", timeZone: "America/Jamaica", region: "Americas", cities: cities("Kingston", "Montego Bay") },
  { code: "TT", name: "Trinidad and Tobago", timeZone: "America/Port_of_Spain", region: "Americas", cities: cities("Port of Spain", "San Fernando") },
  { code: "BB", name: "Barbados", timeZone: "America/Barbados", region: "Americas", cities: cities("Bridgetown") },
  // Middle East (the UAE's weekend is Saturday and Sunday, like the default sending days)
  { code: "AE", name: "United Arab Emirates", timeZone: "Asia/Dubai", region: "Middle East", aliases: ["uae", "u.a.e."], cities: cities("Dubai", "Abu Dhabi", "Sharjah") },
  // Asia and Pacific
  { code: "IN", name: "India", timeZone: "Asia/Kolkata", region: "Asia and Pacific", cities: cities("Mumbai", "Delhi", "Bengaluru", "Chennai", "Hyderabad", "Pune", "Kolkata") },
  { code: "PK", name: "Pakistan", timeZone: "Asia/Karachi", region: "Asia and Pacific", cities: cities("Karachi", "Lahore", "Islamabad") },
  {
    code: "PH",
    name: "Philippines",
    timeZone: "Asia/Manila",
    region: "Asia and Pacific",
    physicalTherapy: true,
    cities: cities("Manila", "Quezon City", "Makati", "Cebu City", "Davao City"),
  },
  { code: "MY", name: "Malaysia", timeZone: "Asia/Kuala_Lumpur", region: "Asia and Pacific", cities: cities("Kuala Lumpur", "Petaling Jaya", "George Town", "Johor Bahru") },
  { code: "SG", name: "Singapore", timeZone: "Asia/Singapore", region: "Asia and Pacific", cities: cities("Singapore") },
  {
    code: "AU",
    name: "Australia",
    timeZone: "Australia/Sydney",
    zones: AU_ZONES,
    region: "Asia and Pacific",
    cities: [
      { name: "Sydney", timeZone: "Australia/Sydney" },
      { name: "Melbourne", timeZone: "Australia/Sydney" },
      { name: "Brisbane", timeZone: "Australia/Brisbane" },
      { name: "Gold Coast", timeZone: "Australia/Brisbane" },
      { name: "Perth", timeZone: "Australia/Perth" },
      { name: "Adelaide", timeZone: "Australia/Adelaide" },
      { name: "Canberra", timeZone: "Australia/Sydney" },
      { name: "Hobart", timeZone: "Australia/Hobart" },
      { name: "Darwin", timeZone: "Australia/Darwin" },
    ],
  },
  { code: "NZ", name: "New Zealand", timeZone: "Pacific/Auckland", region: "Asia and Pacific", cities: cities("Auckland", "Wellington", "Christchurch", "Hamilton") },
];

const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

/** A listed country by its name, code or another spelling ("UK", "USA"); undefined if not listed. */
export function findOutreachCountry(value: string | null | undefined): OutreachCountry | undefined {
  const v = norm(value ?? "");
  if (!v) return OUTREACH_COUNTRIES[0];
  return OUTREACH_COUNTRIES.find((c) => norm(c.name) === v || c.code.toLowerCase() === v || c.aliases?.includes(v));
}

/** The name to store: a listed country's own name, otherwise as typed (empty = Nigeria). */
export function canonicalCountry(value: string | null | undefined): string {
  const listed = findOutreachCountry(value);
  if (listed) return listed.name;
  return (value ?? "").trim().replace(/\s+/g, " ").slice(0, 60) || HOME_COUNTRY;
}

/** Nigeria, or no country saved (clinics found before countries were added). */
export function isHomeCountry(value: string | null | undefined): boolean {
  return findOutreachCountry(value)?.code === "NG";
}

/** True for a real IANA zone name ("Europe/London"). */
export function isValidTimeZone(zone: string | null | undefined): zone is string {
  if (!zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The time zone of clinics in a city: the city's own in a country with several zones (when the
 * city is known), else the country's main zone. Undefined for a country that isn't listed.
 */
export function zoneForPlace(country: string | null | undefined, city?: string | null): string | undefined {
  const listed = findOutreachCountry(country);
  if (!listed) return undefined;
  if (listed.zones && city) {
    const match = listed.cities.find((c) => norm(c.name) === norm(city));
    if (match?.timeZone) return match.timeZone;
  }
  return listed.timeZone;
}

/** "Eastern (New York)" for a zone a listed country names, otherwise the zone itself ("Europe/Paris"). */
export function zoneLabel(zone: string): string {
  for (const c of OUTREACH_COUNTRIES) {
    const named = c.zones?.find((z) => z.timeZone === zone);
    if (named) return named.label;
  }
  return zone.replace(/_/g, " ");
}

/** What to search Google Maps for: clinics and individual physios, in the words used there. */
export function clinicSearchPhrases(city: string, country: string): string[] {
  const place = `${city}, ${country}`;
  return findOutreachCountry(country)?.physicalTherapy
    ? [`physical therapy clinic in ${place}`, `physical therapist in ${place}`]
    : [`physiotherapy clinic in ${place}`, `physiotherapist in ${place}`];
}
