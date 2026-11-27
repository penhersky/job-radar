import { AppSidebar } from "@/components/app-sidebar";
import { PasskeyGate } from "@/components/passkey-gate";
import { TopBar } from "@/components/top-bar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <PasskeyGate>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <TopBar />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </PasskeyGate>
  );
}
