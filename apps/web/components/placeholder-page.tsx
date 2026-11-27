import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { NAV_ITEMS } from "@/lib/nav";

/** Scaffold page used until the real page lands in its milestone. */
export function PlaceholderPage({
  href,
  description,
  milestone,
}: {
  href: string;
  description: string;
  milestone: string;
}) {
  const item = NAV_ITEMS.find((i) => i.href === href);
  if (!item) throw new Error(`Unknown nav item: ${href}`);
  return (
    <>
      <PageHeader title={item.label} description={description} />
      <EmptyState icon={item.icon} title="Nothing here yet">
        This page is built in {milestone}.
      </EmptyState>
    </>
  );
}
