import { countries as regions } from "../../profile/countries.js";
import type {
  LocationResolutionStatus,
  StructuredLocation,
  WorkMode,
} from "./types.js";

interface CityAlias {
  readonly canonical: string;
  readonly country: string;
  readonly patterns: readonly RegExp[];
}

interface CountryAlias {
  readonly code: string;
  readonly patterns: readonly RegExp[];
}

export const CITY_ALIASES: readonly CityAlias[] = [
  {canonical:"Sunnyvale",country:"US",patterns:[/\bSunnyvale(?![a-z])/i]},
  {canonical:"Ann Arbor",country:"US",patterns:[/\bAnn Arbor(?![a-z])/i]},
  {canonical:"Fort Walton Beach",country:"US",patterns:[/\bFort Walton Beach(?![a-z])/i]},
  {canonical:"San Diego",country:"US",patterns:[/\bSan Diego(?![a-z])/i]},
  {canonical:"Freeport, FL",country:"US",patterns:[/\bFreeport, FL(?![a-z])/i]},
  {canonical:"Poway",country:"US",patterns:[/\bPoway(?![a-z])/i]},
  {canonical:"Irvine, CA",country:"US",patterns:[/\bIrvine, CA(?![a-z])/i]},
  {canonical:"Washington, D.C.",country:"US",patterns:[/\bWashington, D\.C\.(?![a-z])/i]},
  {canonical:"Stuttgart",country:"DE",patterns:[/\bStuttgart(?![a-z])/i]},
  {canonical:"Munich",country:"DE",patterns:[/\bMunich(?![a-z])/i]},
  {canonical:"Lisbon",country:"PT",patterns:[/\bLisbon(?![a-z])/i]},
  {canonical:"Gothenburg",country:"SE",patterns:[/\bGothenburg(?![a-z])/i]},
  {canonical:"Riyadh",country:"SA",patterns:[/\bRiyadh(?![a-z])/i]},
  {canonical:"Herzliya",country:"IL",patterns:[/\bHerzliya(?![a-z])/i]},
  // India
  {
    canonical: "Bengaluru",
    country: "IN",
    patterns: [/\bbengaluru\b/i, /\bbangalore\b/i],
  },
  { canonical: "Hyderabad", country: "IN", patterns: [/\bhyderabad\b/i] },
  { canonical: "Pune", country: "IN", patterns: [/\bpune\b/i] },
  { canonical: "Chennai", country: "IN", patterns: [/\bchennai\b/i] },
  { canonical: "Mumbai", country: "IN", patterns: [/\bmumbai\b/i] },
  { canonical: "New Delhi", country: "IN", patterns: [/\bnew\s+delhi\b/i] },
  { canonical: "Delhi", country: "IN", patterns: [/(?<!new\s)\bdelhi\b/i] },
  { canonical: "Noida", country: "IN", patterns: [/\bnoida\b/i] },
  {
    canonical: "Gurugram",
    country: "IN",
    patterns: [/\bgurugram\b/i, /\bgurgaon\b/i],
  },

  // Japan
  { canonical: "Tokyo", country: "JP", patterns: [/\btokyo\b/i, /東京/] },
  { canonical: "Fukuoka", country: "JP", patterns: [/\bfukuoka\b/i, /福岡/] },
  { canonical: "Osaka", country: "JP", patterns: [/\bosaka\b/i, /大阪/] },
  { canonical: "Kyoto", country: "JP", patterns: [/\bkyoto\b/i, /京都/] },
  { canonical: "Yokohama", country: "JP", patterns: [/\byokohama\b/i] },

  // Other observed locations
  { canonical: "Taipei", country: "TW", patterns: [/\btaipei\b/i] },
  { canonical: "Beijing", country: "CN", patterns: [/\bbeijing\b/i] },
  { canonical: "Seoul", country: "KR", patterns: [/\bseoul\b/i] },
  { canonical: "Hong Kong", country: "HK", patterns: [/\bhong\s+kong\b/i] },
  {
    canonical: "New York",
    country: "US",
    patterns: [/\bnew\s+york(?:\s+city)?\b/i],
  },
  {
    canonical: "San Francisco",
    country: "US",
    patterns: [/\bsan\s+francisco\b/i],
  },
  { canonical: "Amsterdam", country: "NL", patterns: [/\bamsterdam\b/i] },
  { canonical: "Berlin", country: "DE", patterns: [/\bberlin\b/i] },
  { canonical: "London", country: "GB", patterns: [/\blondon\b/i] },
  {
    canonical: "Ho Chi Minh City",
    country: "VN",
    patterns: [/\bho\s+chi\s+minh(?:\s+city)?\b/i, /hồ\s+chí\s+minh/i],
  },
];

export const COUNTRY_ALIASES: readonly CountryAlias[] = [
  {code:"AU",patterns:[/\baustralia\b/i]},
  {code:"US",patterns:[/^Arizona$/i]},
  ...regions.map(({ code, name }) => ({ code, patterns: [new RegExp(
    "(?:^|[,;/|]\\s*)" + name.replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "(?=$|[,;/|])", "i")] })),

  { code: "IN", patterns: [/\bindia\b/i] },
  { code: "JP", patterns: [/\bjapan\b/i, /\bjpn\b/i, /日本/] },
  { code: "TW", patterns: [/\btaiwan\b/i] },
  { code: "CN", patterns: [/\bchina\b/i] },
  { code: "KR", patterns: [/\bsouth\s+korea\b/i, /\bkorea\b/i] },
  { code: "HK", patterns: [/\bhong\s+kong\b/i] },
  {
    code: "US",
    patterns: [/\bunited\s+states\b/i, /\busa\b/i, /\bu\.s\.\b/i],
  },
  {
    code: "NL",
    patterns: [/\bnetherlands\b/i, /\bnorth\s+holland\b/i],
  },
  { code: "DE", patterns: [/\bgermany\b/i] },
  { code: "GB", patterns: [/\bunited\s+kingdom\b/i, /\buk\b/i] },
  { code: "VN", patterns: [/\bvietnam\b/i] },
];

function detectWorkModeSignals(text: string): Set<Exclude<WorkMode, "unknown">> {
  const modes = new Set<Exclude<WorkMode, "unknown">>();
  if (/\bhybrid\b/i.test(text) || /ハイブリッド/.test(text)) {
    modes.add("hybrid");
  }
  if (/\bonsite\b/i.test(text) || /\bon-site\b/i.test(text)) {
    modes.add("onsite");
  }
  // "In-Office / Hybrid" represents hybrid rather than pure onsite conflict.
  if (/\bin-office\b/i.test(text) && !modes.has("hybrid")) {
    modes.add("onsite");
  }
  if (/\bremote\b/i.test(text) || /リモート/.test(text)) {
    modes.add("remote");
  }
  return modes;
}

function scanSignals(
  text: string,
  origin: "locationText" | "offices",
  cities: Set<string>,
  countries: Set<string>,
  evidence: string[],
): void {
  for (const city of CITY_ALIASES) {
    if (city.patterns.some((p) => p.test(text))) {
      cities.add(city.canonical);
      countries.add(city.country);
      evidence.push(`${origin}:city:${city.canonical}->${city.country}`);
    }
  }
  for (const country of COUNTRY_ALIASES) {
    if (country.patterns.some((p) => p.test(text))) {
      countries.add(country.code);
      evidence.push(`${origin}:country:${country.code}`);
    }
  }
}

export function normalizeLocation(
  locationText: string | null,
  offices: readonly string[],
): StructuredLocation {
  const textCities = new Set<string>();
  const textCountries = new Set<string>();
  const officeCities = new Set<string>();
  const officeCountries = new Set<string>();
  const evidence: string[] = [];
  const warnings: string[] = [];

  const trimmedText = locationText?.trim() ?? "";
  if (trimmedText.length > 0) {
    scanSignals(trimmedText, "locationText", textCities, textCountries, evidence);
  }

  for (const office of offices) {
    const trimmedOffice = office.trim();
    if (trimmedOffice.length > 0) {
      scanSignals(
        trimmedOffice,
        "offices",
        officeCities,
        officeCountries,
        evidence,
      );
    }
  }

  const allCities = new Set<string>([...textCities, ...officeCities]);
  const allCountries = new Set<string>([...textCountries, ...officeCountries]);

  // Detect work mode from locationText and offices.
  const combinedWorkText = [trimmedText, ...offices].join(" ");
  const modes = detectWorkModeSignals(combinedWorkText);

  let workMode: WorkMode = "unknown";
  if (modes.size === 1) {
    const [only] = modes;
    if (only) workMode = only;
  } else if (modes.size > 1) {
    if (modes.has("hybrid") && !modes.has("remote")) {
      workMode = "hybrid";
    } else {
      workMode = "unknown";
      warnings.push(`conflicting_work_modes:${[...modes].sort().join("+")}`);
    }
  }

  if (workMode === "remote") {
    warnings.push("remote_requires_country_eligibility_verification");
  }

  // Check for conflicts between locationText and offices.
  let hasCountryConflict = false;
  if (textCountries.size > 0 && officeCountries.size > 0) {
    for (const oc of officeCountries) {
      if (!textCountries.has(oc)) {
        hasCountryConflict = true;
      }
    }
    if (hasCountryConflict) {
      warnings.push("office_country_differs_from_location_text");
    }
  }

  if (textCities.size > 0 && officeCities.size > 0) {
    for (const oc of officeCities) {
      if (!textCities.has(oc)) {
        warnings.push("offices_include_additional_cities");
        break;
      }
    }
  }

  let resolutionStatus: LocationResolutionStatus;
  if (allCountries.size === 0 && allCities.size === 0) {
    resolutionStatus = "unknown";
    if (trimmedText.length > 0 || offices.length > 0) {
      warnings.push("unrecognized_location_tokens");
    } else {
      warnings.push("missing_location");
    }
  } else if (hasCountryConflict || modes.size > 1 && workMode === "unknown") {
    resolutionStatus = "ambiguous";
  } else if (allCountries.size > 0 && allCities.size > 0) {
    resolutionStatus = "resolved";
  } else {
    resolutionStatus = "partial";
  }

  return {
    originalLocationText: locationText,
    offices: [...offices],
    countries: [...allCountries].sort(),
    cities: [...allCities].sort(),
    workMode,
    resolutionStatus,
    evidence,
    warnings,
  };
}
