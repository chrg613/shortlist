import { Menu } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { LogoMark } from "../ui/Logo";
import { Sidebar } from "./Sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="flex min-h-screen w-full bg-[#F7F6F3] text-[#171717]">
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:sticky lg:top-0 lg:block lg:h-screen">
        <Sidebar />
      </div>

      {/* Mobile collapsible navigation drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#171717]/25"
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-50 h-full">
            <Sidebar
              showCloseButton
              onNavigate={() => setMobileMenuOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact mobile top bar */}
        <header className="flex h-12 items-center justify-between border-b border-[#E6E4DF] bg-white px-4 lg:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              className="rounded-md p-1.5 text-[#5C5B57] hover:bg-[#F7F6F3] hover:text-[#171717]"
            >
              <Menu size={18} aria-hidden="true" />
            </button>
            <LogoMark />
            <span className="text-[14px] font-semibold tracking-tight text-[#171717]">
              Shortlist
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
