import { z } from "zod";
import { defaultRegistry, KNOWN_JOB_HOSTS } from "@job-radar/adapters";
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

const EXAMPLES = {
  ashby: { version: 1, adapter: "ashby", config: { board: "elevenlabs" }, notes: "Ashby board from jobs.ashbyhq.com/elevenlabs" },
  lever: { version: 1, adapter: "lever", config: { site: "raya", region: "global" } },
  greenhouse: { version: 1, adapter: "greenhouse", config: { token: "gitlab", region: "global" } },
};

/** JSON Schemas generated from the zod schemas (so they never drift), examples and prompt guidelines. */
export const GET = route({ auth: "config" }, async () => ({
  envelope: z.toJSONSchema(ConfigEnvelope),
  batch: z.toJSONSchema(BatchEnvelope),
  adapters: Object.fromEntries(
    Object.entries(defaultRegistry).map(([type, adapter]) => [type, z.toJSONSchema(adapter!.configSchema as z.ZodType, { io: "input" })]),
  ),
  examples: EXAMPLES,
  guidelines: `- ${GUIDELINES}`,
}));
