import { describe, expect, it } from "vitest";
import { applicationColumns, companyColumns, mapApplicationRow, mapCompanyRow, mapResourceRow, resourceColumns } from "./mapRows";
import type { Cell, SheetRow } from "./readXlsx";

const row = (cells: Record<string, string | Cell>, rowNumber = 2): SheetRow => ({
  rowNumber,
  cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, typeof v === "string" ? { text: v } : v])),
});

describe("companies", () => {
  // Headers as seen in the sheet (typos included).
  const headers = ["Name", "Career Page", "Size", "Interest Level", "Linkedin", "Potential Recruter", "Technicl Person", "Count of Applications", "Personal Letters"];
  const cols = companyColumns(headers);

  it("maps every known header and ignores the count column", () => {
    expect(Object.keys(cols.fields).sort()).toEqual(
      ["careerUrl", "interest", "linkedinUrl", "name", "personalLetter", "recruiterContact", "size", "techContact"].sort(),
    );
    expect(cols.unmapped).toEqual([]);
  });

  it("maps a row, preferring hyperlinks", () => {
    const { record, problems } = mapCompanyRow(
      row({
        Name: "ElevenLabs",
        "Career Page": { text: "careers", hyperlink: "https://jobs.ashbyhq.com/elevenlabs" },
        Size: "X-Large",
        "Interest Level": "Interst",
        "Potential Recruter": { text: "Jane", hyperlink: "https://www.linkedin.com/in/jane" },
        "Count of Applications": "3",
      }),
      cols,
    );
    expect(problems).toEqual([]);
    expect(record).toMatchObject({
      company: { name: "ElevenLabs", careerUrl: "https://jobs.ashbyhq.com/elevenlabs", size: "X-Large", interest: "Interst", recruiterContact: "https://www.linkedin.com/in/jane" },
      sourceUrl: "https://jobs.ashbyhq.com/elevenlabs",
      sourceStatus: "unconfigured",
    });
  });

  it("marks sources manual for LinkedIn or missing career pages", () => {
    expect(mapCompanyRow(row({ Name: "A", "Career Page": "https://www.linkedin.com/company/a/jobs" }), cols).record?.sourceStatus).toBe("manual");
    expect(mapCompanyRow(row({ Name: "B" }), cols).record).toMatchObject({ sourceUrl: null, sourceStatus: "manual" });
  });

  it("skips rows without a name and reports non-URL career pages", () => {
    expect(mapCompanyRow(row({ Size: "Small" }), cols)).toEqual({ record: null, problems: ["no company name"] });
    expect(mapCompanyRow(row({ Name: "C", "Career Page": "ask Bob" }), cols).problems[0]).toMatch(/not a URL/);
  });
});

describe("resources", () => {
  it("uses the first URL-like column when no URL header matches", () => {
    const headers = ["Name", "Where", "Comment"];
    const cols = resourceColumns(headers);
    const { record } = mapResourceRow(row({ Name: "Jobgether", Where: "https://jobgether.com", Comment: "remote board" }), cols, headers);
    expect(record).toMatchObject({ resource: { name: "Jobgether", url: "https://jobgether.com", notes: "remote board" }, sourceStatus: "unconfigured" });
  });

  it("folds unmapped columns into notes (real headers: Name, Relevancr, Location, Link)", () => {
    const headers = ["Name", "Relevancr", "Location", "Link"];
    const cols = resourceColumns(headers);
    const { record } = mapResourceRow(row({ Name: "Shuter Smith", Relevancr: "Low", Location: "Netherlands", Link: "https://shutersmith.com/jobs/" }), cols, headers);
    expect(record?.resource).toMatchObject({ url: "https://shutersmith.com/jobs/", notes: "Relevancr: Low\nLocation: Netherlands" });
  });

  it("names a nameless resource after its link's domain", () => {
    const headers = ["Name", "Location", "Link"];
    const { record, problems } = mapResourceRow(row({ Location: "USA", Link: "https://www.recruiterforge.com/jobs/" }), resourceColumns(headers), headers);
    expect(record?.resource.name).toBe("recruiterforge.com");
    expect(problems[0]).toMatch(/no resource name/);
  });
});

describe("real-sheet quirks", () => {
  it("treats '-' placeholders as empty", () => {
    const cols = companyColumns(["Name", "Career Page", "Potential Recruter", "Count of Applucations"]);
    expect(cols.unmapped).toEqual([]);
    const { record, problems } = mapCompanyRow(row({ Name: "X", "Career Page": "-", "Potential Recruter": "-" }), cols);
    expect(problems).toEqual([]);
    expect(record).toMatchObject({ company: { recruiterContact: null, careerUrl: null }, sourceStatus: "manual" });
  });

  it("maps the sheet's statuses and keeps the original wording", () => {
    const cols = applicationColumns(["Date", "Compnay name", "Position", "Staus"]);
    const map = (s: string) => mapApplicationRow(row({ Date: "01.10.2026", "Compnay name": "A", Position: "B", Staus: s }), cols).record;
    expect(map("Requested")).toMatchObject({ status: "applied", extra: { Staus: "Requested" } });
    expect(map("Stoped")).toMatchObject({ status: "withdrawn", extra: { Staus: "Stoped" } });
    expect(map("In progress")).toMatchObject({ status: "screening", extra: { Staus: "In progress" } });
    expect(map("Rejected")).toMatchObject({ status: "rejected", extra: {} });
  });
});

describe("applications", () => {
  const headers = [
    "Date", "Verdict", "Compnay name", "Resource", "Position", "Job link", "Staus", "Need folow up", "Target salery",
    "Contact person", "Has test task", "Start Date", "Prescreening Date", "HR/Recruter Call Date", "Tech interview date", "Feelings",
  ];
  const cols = applicationColumns(headers);

  it("maps every known header; others go to extra", () => {
    expect(Object.keys(cols.fields)).toHaveLength(15);
    expect(cols.unmapped).toEqual(["Feelings"]);
  });

  it("maps a full row", () => {
    const { record, problems } = mapApplicationRow(
      row({
        Date: "05.11.2026",
        Verdict: "Not bad",
        "Compnay name": "Supabase",
        Resource: "Company site",
        Position: "Software Engineer – AI Tooling",
        "Job link": { text: "link", hyperlink: "https://jobs.ashbyhq.com/supabase/123?utm_source=x" },
        Staus: "skiped",
        "Need folow up": "TRUE",
        "Target salery": "$80k",
        "Has test task": "",
        "HR/Recruter Call Date": "10.11.2026",
        Feelings: "good vibes",
      }),
      cols,
    );
    expect(problems).toEqual([]);
    expect(record).toMatchObject({
      appliedOn: "2026-11-05",
      companyName: "Supabase",
      position: "Software Engineer – AI Tooling",
      jobLink: "https://jobs.ashbyhq.com/supabase/123",
      status: "skipped",
      needFollowUp: true,
      hasTestTask: false,
      hrCallDate: "2026-11-10",
      extra: { Feelings: "good vibes" },
    });
  });

  it("keeps unknown statuses in extra and reports them", () => {
    const { record, problems } = mapApplicationRow(row({ Date: "01.10.2026", "Compnay name": "A", Position: "B", Staus: "ghosted" }), cols);
    expect(record).toMatchObject({ status: "applied", extra: { Staus: "ghosted" } });
    expect(problems[0]).toMatch(/unknown status/);
  });

  it("skips rows without a readable date; blank rows silently", () => {
    expect(mapApplicationRow(row({ Date: "??", "Compnay name": "A", Position: "B" }), cols).record).toBeNull();
    expect(mapApplicationRow(row({ Date: "01.10.2026" }), cols)).toEqual({ record: null, problems: [] });
  });

  it("keeps rows without a company as 'Unknown (via <resource>)'", () => {
    const { record, problems } = mapApplicationRow(row({ Date: "01.10.2026", "Compnay name": "-", Resource: "jobgether", Position: "Backend Engineer" }), cols);
    expect(record).toMatchObject({ companyName: "Unknown (via jobgether)", position: "Backend Engineer" });
    expect(problems[0]).toMatch(/no company name/);
  });
});
