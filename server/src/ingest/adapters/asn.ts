import type { EventKind } from '@mayday/shared';
import { pick, readCsv, requireFile, type CsvRow } from '../csv';
import { clean } from '../normalize/text';
import type { SourceAdapter } from '../types';
import { normalizeTabular } from './tabular';

const CATEGORY_KINDS: Record<string, EventKind> = {
  A: 'accident',
  I: 'incident',
  H: 'hijacking',
  C: 'attack',
  O: 'other',
  U: 'other',
};

/**
 * ASN classifies occurrences as a letter and a damage digit (e.g. `A1` is an accident
 * with hull loss, `H2` a hijacking with repairable damage). Combat losses are recorded
 * under `C` with a nature of "Military"; the nature column disambiguates them.
 */
function kindFromCategory(row: CsvRow): EventKind | null {
  const category = clean(pick(row, 'category', 'asn_category'))?.toUpperCase();
  const nature = clean(pick(row, 'nature'))?.toLowerCase() ?? '';
  const letter = category?.charAt(0);
  if (letter === 'C' && /military|combat|war/.test(nature)) return 'combat_loss';
  return letter ? (CATEGORY_KINDS[letter] ?? null) : null;
}

/**
 * Imports a licensed Aviation Safety Network data export. ASN does not offer a public
 * API and its terms prohibit scraping, so this adapter only reads files obtained under
 * a data licence from the Flight Safety Foundation.
 */
export const asnAdapter: SourceAdapter<CsvRow> = {
  source: 'asn',
  description: 'Licensed Aviation Safety Network CSV export (--file)',

  read({ files }) {
    return readCsv(requireFile(files, 'file', 'asn'));
  },

  normalize(row) {
    return normalizeTabular(row, {
      idColumns: ['asn_id', 'id', 'wikibase_id'],
      kind: kindFromCategory,
      titleQuality: 'curated',
      url: (_row, externalId) =>
        /^\d+$/.test(externalId) ? `https://aviation-safety.net/wikibase/${externalId}` : null,
    });
  },
};
