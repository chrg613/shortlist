import {
  UserRound,
  Briefcase,
  Building2,
  Compass,
  Radar,
  FileCheck2,
  LayoutDashboard,
  X,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useHealthQuery } from "../../api/queries";
import { LogoMark } from "../ui/Logo";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/discovery", label: "Discovery", icon: Compass, end: false },
  { to: "/explore", label: "Explore Companies", icon: Radar, end: false },
  { to: "/opportunities", label: "Opportunities", icon: Briefcase, end: false },
  { to: "/applications", label: "Applications", icon: FileCheck2, end: false },
  { to: "/profile", label: "Profile", icon: UserRound, end: false },
  { to: "/companies", label: "Companies", icon: Building2, end: false },
] as const;

const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true"&&!document.querySelector("meta[name=shortlist-hosted]");

interface SidebarProps {
  readonly onNavigate?: () => void;
  readonly showCloseButton?: boolean;
}

export function Sidebar({ onNavigate, showCloseButton = false }: SidebarProps) {
  const health = useHealthQuery();

  let statusLabel = "Checking API…";
  let dotClass = "bg-[#A8A6A0]";
  if (health.isSuccess) {
    statusLabel = "API connected";
    dotClass = "bg-[#16A34A]";
  } else if (health.isError) {
    statusLabel = "API offline";
    dotClass = "bg-[#DC2626]";
  }

  return (
    <aside
      aria-label="Primary navigation"
      className="flex h-full w-[220px] shrink-0 flex-col border-r border-[#E6E4DF] bg-[#FFFFFF]"
    >
      <div className="flex h-13 items-center justify-between border-b border-[#EFEDE8] px-4">
        <div className="flex items-center gap-2.5">
          <LogoMark />
          <span className="text-[14px] font-semibold tracking-tight text-[#171717]">
            Shortlist
          </span>
        </div>
        {showCloseButton ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-[#5C5B57] hover:bg-[#F7F6F3] hover:text-[#171717]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <nav className="flex-1 space-y-0.5 px-2.5 py-3">
        {NAV_ITEMS.filter(item=>IS_DEMO_MODE||!["/opportunities","/companies"].includes(item.to)).map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
                  isActive
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "text-[#5C5B57] hover:bg-[#F7F6F3] hover:text-[#171717]"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={15}
                    strokeWidth={isActive ? 2.1 : 1.75}
                    aria-hidden="true"
                  />
                  <span>{item.to==="/"&&!IS_DEMO_MODE?"Career Plan":item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-[#EFEDE8] px-4 py-3 text-[12px]">
        <div
          className="flex items-center gap-2 text-[#5C5B57]"
          role="status"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`}
            aria-hidden="true"
          />
          <span>{statusLabel}</span>
        </div>
        {IS_DEMO_MODE ? (
          <div className="inline-flex items-center rounded border border-[#E6E4DF] bg-[#FAF9F7] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#5C5B57]">
            Demo mode
          </div>
        ) : null}
      </div>
    </aside>
  );
}
