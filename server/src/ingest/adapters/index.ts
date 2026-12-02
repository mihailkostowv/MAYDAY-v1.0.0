import type { SourceAdapter } from '../types';
import { asnAdapter } from './asn';
import { customAdapter } from './custom';
import { ntsbAdapter } from './ntsb';
import { OFFICIAL_AGENCIES, officialAdapter, type OfficialAgency } from './official';
import { syntheticAdapter } from './synthetic';
import { wikidataAdapter } from './wikidata';

const erase = <Raw>(adapter: SourceAdapter<Raw>) => adapter as unknown as SourceAdapter<unknown>;

export const SOURCE_COMMANDS = ['ntsb', 'wikidata', 'asn', ...OFFICIAL_AGENCIES, 'custom', 'synthetic'] as const;

export function createAdapter(name: string): SourceAdapter<unknown> | null {
  if ((OFFICIAL_AGENCIES as readonly string[]).includes(name)) return erase(officialAdapter(name as OfficialAgency));
  switch (name) {
    case 'ntsb':
      return erase(ntsbAdapter);
    case 'asn':
      return erase(asnAdapter);
    case 'wikidata':
      return erase(wikidataAdapter);
    case 'synthetic':
      return erase(syntheticAdapter);
    case 'custom':
      return erase(customAdapter);
    default:
      return null;
  }
}
