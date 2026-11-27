// Domain types. Source of truth: docs/data-model.md → "Domain types".
export type AdapterType = "ashby"|"lever"|"greenhouse"|"workable"|"workday"|"smartrecruiters"|"recruitee"|"rippling"|"json"|"html"|"browser";
export type SourceStatus = "unconfigured"|"ok"|"suspect"|"broken"|"manual"|"disabled";
export type Workplace = "remote"|"hybrid"|"onsite"|"unknown";

export interface SourceRef {
  id: string; ownerType: "company"|"resource"; ownerName: string;
  url: string | null; adapter: AdapterType | null; adapterConfig: unknown;
  enabled: boolean; status: SourceStatus;
  lastJobCount?: number; consecutiveFailures: number;
  interest?: string | null;               // joined from companies
}

export interface RawJob {                 // adapter output, minimal
  externalId?: string; title: string; url: string;
  location?: string; isRemote?: boolean; workplaceHint?: string;
  department?: string; employmentType?: string; salary?: string;
  postedAt?: string; descriptionText?: string; company?: string;
}

export interface NormalizedJob extends Omit<RawJob,"workplaceHint"> {
  key: string; sourceId: string; companyName: string; workplace: Workplace; url: string;
}

export interface StoredJobLite {          // what diff needs
  key: string; sourceId: string; state: "open"|"closed"; missedRuns: number;
  title: string; location?: string | null;
}

export interface SourceFetchResult { sourceId: string; ok: boolean; jobs: RawJob[]; error?: string; durationMs: number; }
