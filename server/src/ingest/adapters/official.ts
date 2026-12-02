import type { EventKind } from '@mayday/shared';
import { pick, readCsv, requireFile, type CsvRow } from '../csv';
import { clean } from '../normalize/text';
import type { SourceAdapter } from '../types';
import { normalizeTabular } from './tabular';

export const OFFICIAL_AGENCIES = ['aaib', 'bea', 'tsb', 'atsb'] as const;
export type OfficialAgency = (typeof OFFICIAL_AGENCIES)[number];

function kindFromClass(row: CsvRow): EventKind | null {
  const value = clean(pick(row, 'occurrence_class', 'classification'))?.toLowerCase();
  if (!value) return null;
  if (value.includes('incident')) return 'incident';
  if (value.includes('accident')) return 'accident';
  return null;
}

/**
 * Imports occurrence lists published by national investigation bodies (AAIB, BEA,
 * TSB Canada, ATSB) once converted to the shared column layout in docs/ingest.md.
 */
export function officialAdapter(agency: OfficialAgency): SourceAdapter<CsvRow> {
  return {
    source: agency,
    description: `${agency.toUpperCase()} occurrence export in the shared CSV layout (--file)`,

    read({ files }) {
      return readCsv(requireFile(files, 'file', agency));
    },

    normalize(row) {
      return normalizeTabular(row, {
        idColumns: ['report_id', 'occurrence_id', 'id'],
        kind: kindFromClass,
        titleQuality: 'curated',
      });
    },
  };
}
