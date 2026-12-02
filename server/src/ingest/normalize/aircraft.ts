import { clean, smartCase } from './text';

const MANUFACTURERS: Array<[RegExp, string, string]> = [
  [/^(the )?boeing( company| commercial airplanes?)?\b/i, 'boeing', 'Boeing'],
  [/^airbus( industrie| helicopters)?\b/i, 'airbus', 'Airbus'],
  [/^(mcdonnell[- ]douglas|douglas)\b/i, 'douglas', 'Douglas'],
  [/^lockheed( martin)?\b/i, 'lockheed', 'Lockheed'],
  [/^(cessna|textron aviation)\b/i, 'cessna', 'Cessna'],
  [/^piper( aircraft)?\b/i, 'piper', 'Piper'],
  [/^(beech|beechcraft|raytheon)\b/i, 'beech', 'Beechcraft'],
  [/^(de ?havilland( canada)?|dhc)\b/i, 'dehavilland', 'de Havilland'],
  [/^embraer\b/i, 'embraer', 'Embraer'],
  [/^(bombardier|canadair)\b/i, 'bombardier', 'Bombardier'],
  [/^atr\b/i, 'atr', 'ATR'],
  [/^antonov\b/i, 'antonov', 'Antonov'],
  [/^tupolev\b/i, 'tupolev', 'Tupolev'],
  [/^ilyushin\b/i, 'ilyushin', 'Ilyushin'],
  [/^yakovlev\b/i, 'yakovlev', 'Yakovlev'],
  [/^fokker\b/i, 'fokker', 'Fokker'],
  [/^saab\b/i, 'saab', 'Saab'],
  [/^cirrus( design)?\b/i, 'cirrus', 'Cirrus'],
  [/^mooney\b/i, 'mooney', 'Mooney'],
  [/^bell( helicopter( textron)?)?\b/i, 'bell', 'Bell'],
  [/^robinson( helicopter)?\b/i, 'robinson', 'Robinson'],
  [/^sikorsky\b/i, 'sikorsky', 'Sikorsky'],
  [/^(eurocopter|aerospatiale)\b/i, 'eurocopter', 'Eurocopter'],
  [/^grumman\b/i, 'grumman', 'Grumman'],
  [/^(british aerospace|bae( systems)?|hawker siddeley)\b/i, 'bae', 'BAe'],
  [/^vickers\b/i, 'vickers', 'Vickers'],
  [/^convair\b/i, 'convair', 'Convair'],
  [/^learjet\b/i, 'learjet', 'Learjet'],
  [/^gulfstream\b/i, 'gulfstream', 'Gulfstream'],
  [/^pilatus\b/i, 'pilatus', 'Pilatus'],
  [/^let\b/i, 'let', 'LET'],
  [/^(mil|mil moscow helicopter plant)\b/i, 'mil', 'Mil'],
];

const ICAO_DESIGNATORS: Record<string, string> = {
  B703: 'boeing-707',
  B712: 'boeing-717',
  B721: 'boeing-727',
  B722: 'boeing-727',
  B731: 'boeing-737',
  B732: 'boeing-737',
  B733: 'boeing-737',
  B734: 'boeing-737',
  B735: 'boeing-737',
  B736: 'boeing-737',
  B737: 'boeing-737',
  B738: 'boeing-737',
  B739: 'boeing-737',
  B37M: 'boeing-737',
  B38M: 'boeing-737',
  B39M: 'boeing-737',
  B741: 'boeing-747',
  B742: 'boeing-747',
  B743: 'boeing-747',
  B744: 'boeing-747',
  B748: 'boeing-747',
  B752: 'boeing-757',
  B753: 'boeing-757',
  B762: 'boeing-767',
  B763: 'boeing-767',
  B764: 'boeing-767',
  B772: 'boeing-777',
  B773: 'boeing-777',
  B77W: 'boeing-777',
  B788: 'boeing-787',
  B789: 'boeing-787',
  B78X: 'boeing-787',
  A318: 'airbus-320',
  A319: 'airbus-320',
  A320: 'airbus-320',
  A321: 'airbus-320',
  A20N: 'airbus-320',
  A21N: 'airbus-320',
  A306: 'airbus-300',
  A310: 'airbus-310',
  A332: 'airbus-330',
  A333: 'airbus-330',
  A343: 'airbus-340',
  A346: 'airbus-340',
  A359: 'airbus-350',
  A388: 'airbus-380',
  DC3: 'douglas-dc3',
  DC6: 'douglas-dc6',
  DC10: 'douglas-dc10',
  MD11: 'douglas-md11',
  MD82: 'douglas-md80',
  MD83: 'douglas-md80',
  MD88: 'douglas-md80',
  C150: 'cessna-150',
  C152: 'cessna-152',
  C172: 'cessna-172',
  C182: 'cessna-182',
  C208: 'cessna-208',
  P28A: 'piper-pa28',
  AT72: 'atr-72',
  AT76: 'atr-72',
  AT43: 'atr-42',
  AT45: 'atr-42',
  DH8D: 'dehavilland-dhc8',
  CRJ2: 'bombardier-crj',
  CRJ7: 'bombardier-crj',
  CRJ9: 'bombardier-crj',
  E190: 'embraer-190',
  E145: 'embraer-145',
};

const CORPORATE_SUFFIX =
  /[\s,]+(aircraft|airplane|aviation|aerospace|industries|industrie|company|corporation|corp|co|inc|ltd|llc|gmbh|s\.?a\.?s?|s\.?p\.?a)\.?$/i;

/** Removes trailing corporate words so "Cessna Aircraft Company" normalises like "CESSNA". */
export function cleanManufacturer(value: unknown): string | null {
  let text = clean(value);
  if (!text) return null;
  for (let previous = ''; previous !== text;) {
    previous = text;
    text = text.replace(CORPORATE_SUFFIX, '').trim();
  }
  return text || null;
}

/** Maps an ICAO type designator such as `B738` to a family key, when known. */
export function familyFromDesignator(value: unknown): string | null {
  const code = clean(value)?.toUpperCase();
  return code ? (ICAO_DESIGNATORS[code] ?? null) : null;
}

export interface AircraftIdentity {
  display: string | null;
  family: string | null;
}

function modelBase(model: string): string | null {
  const upper = model.toUpperCase().replace(/\s+/g, ' ').trim();
  const lettered = /^([A-Z]{1,3})[- ]?(\d{1,4})/.exec(upper);
  if (lettered) {
    const prefix = lettered[1]!;
    const digits = lettered[2]!;
    if (prefix === 'A' || prefix === 'B') return digits;
    return `${prefix}${digits}`.toLowerCase();
  }
  const numeric = /^(\d{2,4})/.exec(upper);
  return numeric ? numeric[1]! : null;
}

/**
 * Derives a display name and a family key from free-text aircraft descriptions.
 * Families let the deduplicator treat "Boeing 737-8AS" and "B738" as the same type.
 */
export function identifyAircraft(make: unknown, model?: unknown): AircraftIdentity {
  const makeText = clean(make);
  const modelText = clean(model);
  const combined = [makeText, modelText].filter(Boolean).join(' ').trim();
  if (!combined) return { display: null, family: null };

  const designator = combined.toUpperCase();
  if (!modelText && ICAO_DESIGNATORS[designator]) {
    return { display: designator, family: ICAO_DESIGNATORS[designator]! };
  }

  for (const [pattern, key, label] of MANUFACTURERS) {
    const match = pattern.exec(combined);
    if (!match) continue;
    const remainder = combined.slice(match[0].length).trim();
    const base = remainder ? modelBase(remainder) : null;
    const display = remainder ? `${label} ${smartCase(remainder)}` : label;
    return { display, family: base ? `${key}-${base}` : null };
  }

  return { display: smartCase(combined), family: null };
}
