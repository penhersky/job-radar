import { z } from "zod";

/** A regex source string; rejected if `new RegExp(src, "i")` throws. */
export const RegexSource = z.string().min(1).superRefine((src, ctx) => {
  try {
    new RegExp(src, "i");
  } catch (e) {
    ctx.addIssue({ code: "custom", message: `invalid regex: ${(e as Error).message}` });
  }
});

/** Mirrors config/profile.example.yaml. Stored in settings.profile. */
export const ProfileSchema = z.object({
  skipInterestLevels: z.array(z.string()).default([]),
  interestOrder: z.array(z.string()).default([]),
  fetch: z
    .object({
      concurrency: z.number().int().min(1).max(8).default(4),
      timeoutMs: z.number().int().min(1000).max(60_000).default(20_000),
      maxJobsPerSource: z.number().int().min(1).max(10_000).default(2000),
    })
    .prefault({}),
  filters: z.object({
    titles: z.object({
      include: z.array(RegexSource).min(1),
      exclude: z.array(RegexSource).default([]),
      searchTerms: z.array(z.string().min(1)).default([]),
    }),
    location: z.object({
      accept: z.array(RegexSource).default([]),
      reject: z.array(RegexSource).default([]),
      restrictedRegions: z.array(RegexSource).default([]),
      allowCities: z.array(z.string().min(1)).default([]),
    }),
  }),
  scoring: z
    .object({
      enabled: z.boolean().default(false),
      minScoreToNotify: z.number().int().min(0).max(100).default(60),
      maxCallsPerRun: z.number().int().min(0).max(500).default(40),
    })
    .prefault({}),
  notify: z
    .object({
      /** Off: the scan sends no Telegram digest; jobs stay un-notified and go out once it's back on. */
      enabled: z.boolean().default(true),
      notifyWhenEmpty: z.boolean().default(false),
      timezone: z.string().default("Europe/Kyiv"),
    })
    .prefault({}),
});

export type Profile = z.infer<typeof ProfileSchema>;

/** Stored in settings.candidate. */
export const CandidateSchema = z.object({ markdown: z.string() });
export type Candidate = z.infer<typeof CandidateSchema>;
