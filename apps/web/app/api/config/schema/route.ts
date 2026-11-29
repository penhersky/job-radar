import { z } from "zod";
import { BrowserConfig, defaultRegistry, KNOWN_JOB_HOSTS } from "@job-radar/adapters";
import { BatchEnvelope, ConfigEnvelope } from "@job-radar/config";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const GUIDELINES = [
  'Return a JSON envelope: { "version": 1, "adapter": "<type>", "config": { ... }, "notes": "<at most 500 chars: the tool and the page it used>" }.',
  "Return selectors and paths only. Prefer stable selectors (semantic tags, data-* attributes, ids) over generated class names such as css-1x2y3z or sc-abc.",
  "The item selector must match one element per job posting, not navigation, filters or footer links.",
  "URLs must be job detail or apply links.",
  `Every URL in the config must be on the source's own domain or a known job-board host (${KNOWN_JOB_HOSTS.join(", ")}). No IP addresses, localhost or private hosts.`,
  "No Cookie, Authorization or API-key headers: the page must work without signing in.",
  "For a company on a known ATS, use that adapter with the board slug instead of a generic config.",
  "Validate first with POST /api/sources/{id}/config?mode=validate, then save with mode=save.",
].join("\n- ");

/** One worked envelope per adapter kind (docs/adapters.md); the generic ones are what the external tool writes most. */
const EXAMPLES = {
  json: {
    version: 1,
    adapter: "json",
    config: {
      request: { url: "https://acme.dev/api/careers/jobs?limit=500", method: "GET", headers: { Accept: "application/json" } },
      pagination: { type: "none" },
      itemsPath: "data.jobs",
      fields: {
        externalId: "id",
        title: "title",
        url: "https://acme.dev/careers/{slug}",
        location: "location.name",
        department: "team.name",
        postedAt: "publishedAt",
        remote: "isRemote",
      },
    },
    notes: "jobs JSON seen in DevTools → Network on https://acme.dev/careers",
  },
  html: {
    version: 1,
    adapter: "html",
    config: {
      url: "https://acme.dev/careers",
      itemSelector: "ul[data-testid=job-list] > li",
      fields: {
        title: { selector: "h3" },
        url: { selector: "a", attr: "href" },
        location: { selector: "[data-field=location]" },
        department: { selector: "span.team" },
      },
      pagination: { nextSelector: "a[rel=next]", maxPages: 5 },
    },
    notes: "server-rendered list on https://acme.dev/careers",
  },
  browser: {
    version: 1,
    adapter: "browser",
    config: {
      url: "https://acme.dev/careers",
      waitForSelector: "[data-testid=job-card]",
      scrollToBottom: true,
      timeoutMs: 30000,
      itemSelector: "[data-testid=job-card]",
      fields: { title: { selector: "h3" }, url: { selector: "a", attr: "href" }, location: { selector: ".location" } },
    },
    notes: "client-rendered list on https://acme.dev/careers (no jobs in the static HTML)",
  },
  ashby: { version: 1, adapter: "ashby", config: { board: "elevenlabs" }, notes: "Ashby board from jobs.ashbyhq.com/elevenlabs" },
  lever: { version: 1, adapter: "lever", config: { site: "raya", region: "global" } },
  greenhouse: { version: 1, adapter: "greenhouse", config: { token: "gitlab", region: "global" } },
  workable: { version: 1, adapter: "workable", config: { account: "zyte" } },
  workday: { version: 1, adapter: "workday", config: { origin: "https://insulet.wd5.myworkdayjobs.com", tenant: "insulet", site: "insuletcareers" } },
  smartrecruiters: { version: 1, adapter: "smartrecruiters", config: { companyId: "Ubisoft2" } },
  recruitee: { version: 1, adapter: "recruitee", config: { company: "channable" } },
  rippling: { version: 1, adapter: "rippling", config: { slug: "dynamo-ai" } },
};

const jsonSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input" });

/** JSON Schemas generated from the zod schemas (so they never drift), examples and prompt guidelines. */
export const GET = route({ auth: "config" }, async () => ({
  envelope: z.toJSONSchema(ConfigEnvelope),
  batch: z.toJSONSchema(BatchEnvelope),
  adapters: {
    ...Object.fromEntries(Object.entries(defaultRegistry).map(([type, adapter]) => [type, jsonSchema(adapter!.configSchema as z.ZodType)])),
    // The browser adapter itself is worker-only; its config schema is plain zod in the main entry.
    browser: jsonSchema(BrowserConfig),
  },
  examples: EXAMPLES,
  guidelines: `- ${GUIDELINES}`,
}));
