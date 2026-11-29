import { describe, expect, it } from "vitest";
import { toCsv, type CsvColumn } from "./csv";

type Row = { name: string; n?: number | null; ok?: boolean };

describe("toCsv", () => {
  const cols: CsvColumn<Row>[] = [
    { header: "Name", value: (r) => r.name },
    { header: "N", value: (r) => r.n },
    { header: "OK", value: (r) => r.ok },
  ];

  it("quotes every field, doubles quotes, keeps commas, newlines and Cyrillic, ends lines with CRLF", () => {
    const csv = toCsv(cols, [{ name: 'Київ, "Dev"\nline 2', n: 3, ok: true }, { name: "x", n: null }]);
    expect(csv).toBe('"Name","N","OK"\r\n"Київ, ""Dev""\nline 2","3","TRUE"\r\n"x","",""\r\n');
  });

  it("defuses formula-looking cells but leaves negative numbers and dashes alone", () => {
    const one = (name: string) => toCsv([cols[0]!], [{ name }]).split("\r\n")[1];
    expect(one("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(one("+1 call")).toBe(`"'+1 call"`);
    expect(one("@me")).toBe(`"'@me"`);
    expect(one("-cmd")).toBe(`"'-cmd"`);
    expect(one("-5")).toBe(`"-5"`);
    expect(one("- note")).toBe(`"- note"`);
    expect(one("-")).toBe(`"-"`);
  });

  it("writes just the header for no rows", () => {
    expect(toCsv(cols, [])).toBe('"Name","N","OK"\r\n');
  });
});
