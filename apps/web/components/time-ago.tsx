"use client";

import { useEffect, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime, formatRelative } from "@/lib/format";

/** "2 hours ago" with the exact Kyiv time in a tooltip; refreshes every minute. */
export function TimeAgo({ date, prefix, className }: { date: string | Date | null | undefined; prefix?: string; className?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (!date) return <span className={className}>–</span>;
  const iso = new Date(date).toISOString();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={iso} className={className} suppressHydrationWarning>
          {prefix ? `${prefix} ` : ""}
          {formatRelative(date, now)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{formatDateTime(date)} (Kyiv)</TooltipContent>
    </Tooltip>
  );
}
