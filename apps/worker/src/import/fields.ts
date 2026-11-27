/** lowercase, strip non-alphanumerics: "Compnay name" → "compnayname". */
export const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** field → accepted normalized headers (the sheet has typos; keep them). */
export type FieldSpec<F extends string> = Record<F, readonly string[]>;

export const COMPANY_FIELDS = {
  name: ["name", "company", "companyname", "compnayname"],
  careerUrl: ["careerpage", "careerspage", "career", "careers", "careerurl", "careerslink", "jobspage", "jobs"],
  size: ["size", "companysize"],
  interest: ["interestlevel", "interest", "interstlevel", "intrestlevel"],
  linkedinUrl: ["linkedin", "linkedinurl", "linkedinpage", "linkedinlink"],
  recruiterContact: ["potentialrecruter", "potentialrecruiter", "recruiter", "recruter"],
  techContact: ["techniclperson", "technicalperson", "techperson", "techcontact"],
  personalLetter: ["personalletters", "personalletter", "coverletter", "letter"],
  notes: ["notes", "note", "comment", "comments"],
} as const satisfies FieldSpec<string>;

/** Known columns that are deliberately not imported. */
export const COMPANY_IGNORED = ["countofapplications", "countofapplucations", "applications"];

export const RESOURCE_FIELDS = {
  name: ["name", "resource", "resourcename", "agency", "title"],
  url: ["url", "link", "website", "site", "careerpage", "jobspage", "page"],
  kind: ["kind", "type", "category"],
  notes: ["notes", "note", "comment", "comments", "description"],
} as const satisfies FieldSpec<string>;

export const APPLICATION_FIELDS = {
  appliedOn: ["date", "applieddate", "appliedon", "dateapplied", "applicationdate"],
  verdict: ["verdict"],
  companyName: ["compnayname", "companyname", "company"],
  resource: ["resource", "source"],
  position: ["position", "role", "jobtitle", "title", "vacancy"],
  jobLink: ["joblink", "link", "url", "vacancylink", "joburl"],
  status: ["staus", "status"],
  needFollowUp: ["needfolowup", "needfollowup", "followup", "folowup"],
  targetSalary: ["targetsalery", "targetsalary", "salary", "expectedsalary"],
  contactPerson: ["contactperson", "contact"],
  hasTestTask: ["hastesttask", "testtask"],
  startDate: ["startdate"],
  prescreeningDate: ["prescreeningdate", "prescreening"],
  hrCallDate: ["hrrecrutercalldate", "hrrecruitercalldate", "hrcalldate", "hrcall", "recrutercalldate", "recruitercalldate"],
  techInterviewDate: ["technicalinterviewdate", "techinterviewdate", "techinterview", "technicalinterview", "interviewdate"],
  notes: ["notes", "note", "comment", "comments"],
} as const satisfies FieldSpec<string>;

export interface ColumnMap<F extends string> {
  /** field → original header */
  fields: Partial<Record<F, string>>;
  /** Headers that matched no field (go to `extra` for applications). */
  unmapped: string[];
}

/** Match headers to fields by normalized name. The first header wins per field. */
export function resolveColumns<F extends string>(headers: readonly string[], spec: FieldSpec<F>, ignored: readonly string[] = []): ColumnMap<F> {
  const fields: Partial<Record<F, string>> = {};
  const unmapped: string[] = [];
  for (const header of headers) {
    const n = normalizeHeader(header);
    const field = (Object.keys(spec) as F[]).find((f) => !fields[f] && spec[f].includes(n));
    if (field) fields[field] = header;
    else if (!ignored.includes(n)) unmapped.push(header);
  }
  return { fields, unmapped };
}
