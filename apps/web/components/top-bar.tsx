import { Play } from "lucide-react";
import { LockButton } from "@/components/passkey-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

/** Top bar: last-run chip and Run scan (both wired up in M3). */
export function TopBar() {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <SidebarTrigger className="-ml-1" aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <div className="ml-auto flex items-center gap-2">
        <Badge variant="outline" className="hidden font-normal text-muted-foreground sm:inline-flex">
          No runs yet
        </Badge>
        <Button size="sm" disabled title="Available in M3">
          <Play aria-hidden />
          Run scan
        </Button>
        <LockButton />
      </div>
    </header>
  );
}
