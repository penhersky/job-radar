import { describe, expect, it } from "vitest";
import { buildProgram, NotImplementedError } from "./program";

const COMMANDS = [
  "scan",
  "task",
  "sheet:inspect",
  "seed",
  "sources:detect",
  "sources:test",
  "sources:set-config",
  "telegram:test",
  "digest:preview",
  "sources:setup",
  "sources:repair",
  "eval:score",
];

describe("worker CLI", () => {
  it("registers every command from CLAUDE.md", () => {
    expect(buildProgram().commands.map((c) => c.name())).toEqual(COMMANDS);
  });

  it("scan exposes the documented options", () => {
    const scan = buildProgram().commands.find((c) => c.name() === "scan")!;
    const flags = scan.options.map((o) => o.long);
    expect(flags).toEqual(
      expect.arrayContaining(["--source", "--dry-run", "--no-notify", "--include-broken", "--trigger"]),
    );
  });

  it("unbuilt commands report their milestone", async () => {
    const program = buildProgram().exitOverride();
    await expect(program.parseAsync(["node", "worker", "eval:score"])).rejects.toThrow(NotImplementedError);
    await expect(program.parseAsync(["node", "worker", "eval:score"])).rejects.toThrow("not implemented (M6)");
  });
});
