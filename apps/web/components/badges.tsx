import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { scoreTone, shortSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE: Record<ReturnType<typeof scoreTone>, string> = {
  good: "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950",
  ok: "bg-amber-500 text-amber-950",
  low: "bg-muted text-muted-foreground",
  none: "border-border text-muted-foreground",
};

/** Score badge: ≥ 75 green, 60–74 amber, < 60 gray, none = "–" (scores arrive in M6). */
export function ScoreBadge({ score, summary }: { score: number | null | undefined; summary?: string | null }) {
  const tone = scoreTone(score);
  const badge = (
    <Badge variant={tone === "none" ? "outline" : "default"} className={cn("tabular-nums", TONE[tone])} aria-label={score == null ? "No score" : `Score ${score}`}>
      {score ?? "–"}
    </Badge>
  );
  if (!summary) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent className="max-w-xs">{summary}</TooltipContent>
    </Tooltip>
  );
}

const STATUS: Record<string, string> = {
  ok: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  suspect: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  broken: "bg-destructive/10 text-destructive",
  unconfigured: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  manual: "bg-muted text-muted-foreground",
  disabled: "bg-muted text-muted-foreground line-through",
  running: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  queued: "bg-muted text-muted-foreground",
  succeeded: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  partial: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  failed: "bg-destructive/10 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

/** Source status, run status or task status. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return <Badge className={cn("font-medium", STATUS[status] ?? "bg-muted text-muted-foreground", className)}>{status}</Badge>;
}

export function WorkplaceBadge({ workplace }: { workplace: string | null | undefined }) {
  if (!workplace || workplace === "unknown") return null;
  return (
    <Badge variant="outline" className="capitalize">
      {workplace}
    </Badge>
  );
}

export function InterestBadge({ interest }: { interest: string | null | undefined }) {
  if (!interest) return null;
  return <Badge variant="secondary">{interest}</Badge>;
}

export function SizeLabel({ size }: { size: string | null | undefined }) {
  const s = shortSize(size);
  return s ? <span className="text-xs text-muted-foreground">{s}</span> : null;
}
