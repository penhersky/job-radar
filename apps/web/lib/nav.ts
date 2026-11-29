import {
  Activity,
  Building2,
  Inbox,
  KanbanSquare,
  ListChecks,
  Radio,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** A live count shown next to the label. */
  badge?: "followUp";
}

/** Sidebar order from docs/web-ui.md → Layout. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/jobs", label: "Jobs", icon: ListChecks },
  { href: "/companies", label: "Companies", icon: Building2 },
  { href: "/sources", label: "Sources", icon: Radio },
  { href: "/applications", label: "Applications", icon: KanbanSquare, badge: "followUp" },
  { href: "/runs", label: "Runs", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
