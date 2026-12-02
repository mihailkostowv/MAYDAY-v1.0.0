import { clean } from './text';

const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

const HISTORICAL: Record<string, string> = {
  SU: 'Soviet Union',
  YU: 'Yugoslavia',
  CS: 'Czechoslovakia',
  DD: 'East Germany',
};

const ALIASES: Record<string, string> = {
  'united states of america': 'US',
  usa: 'US',
  'u.s.a.': 'US',
  'u.s.': 'US',
  america: 'US',
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  russia: 'RU',
  'russian federation': 'RU',
  ussr: 'SU',
  'soviet union': 'SU',
  'west germany': 'DE',
  'federal republic of germany': 'DE',
  'east germany': 'DD',
  'german democratic republic': 'DD',
  czechoslovakia: 'CS',
  yugoslavia: 'YU',
  burma: 'MM',
  'ivory coast': 'CI',
  "cote d'ivoire": 'CI',
  zaire: 'CD',
  'democratic republic of the congo': 'CD',
  'republic of the congo': 'CG',
  'south korea': 'KR',
  'republic of korea': 'KR',
  'north korea': 'KP',
  iran: 'IR',
  syria: 'SY',
  laos: 'LA',
  vietnam: 'VN',
  'viet nam': 'VN',
  taiwan: 'TW',
  macedonia: 'MK',
  'czech republic': 'CZ',
  turkey: 'TR',
  turkiye: 'TR',
  swaziland: 'SZ',
  'cape verde': 'CV',
  'east timor': 'TL',
  bolivia: 'BO',
  venezuela: 'VE',
  tanzania: 'TZ',
  moldova: 'MD',
  'the netherlands': 'NL',
  holland: 'NL',
  'the bahamas': 'BS',
  'the gambia': 'GM',
};

const ISO3: Record<string, string> = {
  USA: 'US',
  CAN: 'CA',
  MEX: 'MX',
  GBR: 'GB',
  IRL: 'IE',
  FRA: 'FR',
  DEU: 'DE',
  ITA: 'IT',
  ESP: 'ES',
  PRT: 'PT',
  NLD: 'NL',
  BEL: 'BE',
  LUX: 'LU',
  CHE: 'CH',
  AUT: 'AT',
  DNK: 'DK',
  NOR: 'NO',
  SWE: 'SE',
  FIN: 'FI',
  ISL: 'IS',
  POL: 'PL',
  CZE: 'CZ',
  SVK: 'SK',
  HUN: 'HU',
  ROU: 'RO',
  BGR: 'BG',
  GRC: 'GR',
  TUR: 'TR',
  CYP: 'CY',
  MLT: 'MT',
  HRV: 'HR',
  SVN: 'SI',
  SRB: 'RS',
  BIH: 'BA',
  MNE: 'ME',
  ALB: 'AL',
  MKD: 'MK',
  UKR: 'UA',
  BLR: 'BY',
  RUS: 'RU',
  EST: 'EE',
  LVA: 'LV',
  LTU: 'LT',
  GEO: 'GE',
  ARM: 'AM',
  AZE: 'AZ',
  KAZ: 'KZ',
  UZB: 'UZ',
  ISR: 'IL',
  JOR: 'JO',
  LBN: 'LB',
  SYR: 'SY',
  IRQ: 'IQ',
  IRN: 'IR',
  SAU: 'SA',
  ARE: 'AE',
  QAT: 'QA',
  KWT: 'KW',
  OMN: 'OM',
  YEM: 'YE',
  EGY: 'EG',
  LBY: 'LY',
  TUN: 'TN',
  DZA: 'DZ',
  MAR: 'MA',
  SDN: 'SD',
  ETH: 'ET',
  KEN: 'KE',
  TZA: 'TZ',
  UGA: 'UG',
  NGA: 'NG',
  GHA: 'GH',
  CMR: 'CM',
  COD: 'CD',
  AGO: 'AO',
  ZAF: 'ZA',
  NAM: 'NA',
  BWA: 'BW',
  ZWE: 'ZW',
  ZMB: 'ZM',
  MOZ: 'MZ',
  MDG: 'MG',
  SEN: 'SN',
  IND: 'IN',
  PAK: 'PK',
  AFG: 'AF',
  BGD: 'BD',
  NPL: 'NP',
  LKA: 'LK',
  CHN: 'CN',
  HKG: 'HK',
  TWN: 'TW',
  JPN: 'JP',
  KOR: 'KR',
  PRK: 'KP',
  MNG: 'MN',
  VNM: 'VN',
  THA: 'TH',
  MMR: 'MM',
  LAO: 'LA',
  KHM: 'KH',
  MYS: 'MY',
  SGP: 'SG',
  IDN: 'ID',
  PHL: 'PH',
  AUS: 'AU',
  NZL: 'NZ',
  PNG: 'PG',
  FJI: 'FJ',
  BRA: 'BR',
  ARG: 'AR',
  CHL: 'CL',
  PER: 'PE',
  COL: 'CO',
  VEN: 'VE',
  ECU: 'EC',
  BOL: 'BO',
  PRY: 'PY',
  URY: 'UY',
  GUY: 'GY',
  CUB: 'CU',
  DOM: 'DO',
  HTI: 'HT',
  JAM: 'JM',
  BHS: 'BS',
  PRI: 'PR',
  GTM: 'GT',
  HND: 'HN',
  SLV: 'SV',
  NIC: 'NI',
  CRI: 'CR',
  PAN: 'PA',
  BLZ: 'BZ',
  TTO: 'TT',
  GRL: 'GL',
  VIR: 'VI',
  GUM: 'GU',
  ASM: 'AS',
  MNP: 'MP',
};

const NON_COUNTRY_CODES = new Set(['EU', 'EZ', 'UN', 'UK', 'QO', 'XA', 'XB', 'ZZ']);

let nameIndex: Map<string, string> | null = null;

function foldName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z' .]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildNameIndex(): Map<string, string> {
  const index = new Map<string, string>();
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const first of letters) {
    for (const second of letters) {
      const code = first + second;
      if (NON_COUNTRY_CODES.has(code)) continue;
      const name = regionNames.of(code);
      if (name && name !== code && !index.has(foldName(name))) index.set(foldName(name), code);
    }
  }
  for (const [alias, code] of Object.entries(ALIASES)) index.set(foldName(alias), code);
  return index;
}

export function countryName(code: string | null | undefined): string | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  return HISTORICAL[upper] ?? regionNames.of(upper) ?? null;
}

/** Resolves ISO alpha-2, alpha-3, English names and common historical names to an alpha-2 code. */
export function normalizeCountry(value: unknown): string | null {
  const text = clean(value);
  if (!text) return null;
  const upper = text.toUpperCase();
  nameIndex ??= buildNameIndex();
  const alias = nameIndex.get(foldName(text));
  if (/^[A-Z]{2}$/.test(upper) && !NON_COUNTRY_CODES.has(upper) && countryName(upper)) return upper;
  if (alias && text.length <= 3) return alias;
  if (/^[A-Z]{3}$/.test(upper) && ISO3[upper]) return ISO3[upper];
  return alias ?? null;
}
