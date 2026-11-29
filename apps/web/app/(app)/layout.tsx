import { AppSidebar } from "@/components/app-sidebar";
import { ApplicationDrawerProvider } from "@/components/applications/application-drawer";
import { TopBar } from "@/components/top-bar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { email } = await requireUser();
  return (
    <SidebarProvider>
      <ApplicationDrawerProvider>
        <AppSidebar />
        <SidebarInset>
          <TopBar email={email} />
          <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
            {children}
          </main>
        </SidebarInset>
      </ApplicationDrawerProvider>
    </SidebarProvider>
  );
}
