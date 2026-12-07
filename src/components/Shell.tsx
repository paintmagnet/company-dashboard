import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuthActions } from "@convex-dev/auth/react";
import { KeyRound, LogOut, Moon, PanelLeft, Plug, Sun } from "lucide-react";
import { NAV_GROUPS, PAGES, hueFor } from "../lib/pages";

type Me = { name: string; email: string; role: "owner" | "member" };

export default function Shell({ me, pages, children }: { me: Me; pages: typeof PAGES; children: React.ReactNode }) {
  const { signOut } = useAuthActions();
  const hue = hueFor(useLocation().pathname);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar") === "collapsed");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("sidebar", next ? "collapsed" : "open");
  };
  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  };

  // Sidebar sections: what you sell, who you serve, the team, then owner settings.
  const sections = [
    ...NAV_GROUPS.map((g) => ({ title: g, items: pages.filter((p) => p.group === g).map((p) => ({ to: p.path, label: p.label, Icon: p.icon })) })),
    ...(me.role === "owner" ? [{ title: "Settings", items: [
      { to: "/connections", label: "Connections", Icon: Plug },
      { to: "/access", label: "Access", Icon: KeyRound },
    ] }] : []),
  ].filter((sec) => sec.items.length > 0);
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${
      isActive
        ? "hue-fill hue-glow font-semibold"
        : "font-medium text-slate-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
    }`;

  return (
    <div data-hue={hue} className="app-ground flex min-h-full">
      <aside className={`outline-hue sticky top-4 my-4 ml-4 flex h-[calc(100vh-2rem)] shrink-0 flex-col rounded-3xl ${collapsed ? "w-16" : "w-60"}`} style={{ boxShadow: "0 20px 50px -24px var(--h-glow)" }}>
        <div className="flex h-16 items-center gap-2 px-3">
          <button className="btn !border-0 !p-2" onClick={toggleSidebar} aria-label="Toggle sidebar"><PanelLeft size={18} /></button>
          {!collapsed && (
            <span className="flex items-center gap-2 truncate text-base font-bold">
              <img src="/favicon.svg" alt="" className="h-5 w-5 rounded" /> Paint Magnet
            </span>
          )}
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto px-2 pb-2">
          {sections.map((sec) => (
            <div key={sec.title || "main"} className="space-y-1">
              {sec.title && (collapsed
                ? <div className="mx-3 border-t border-zinc-200 dark:border-zinc-800" />
                : <div className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">{sec.title}</div>)}
              {sec.items.map(({ to, label, Icon }) => (
                <NavLink key={to} to={to} className={link} title={label}>
                  <Icon size={18} className="shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="space-y-1 border-t border-zinc-200 p-2 dark:border-zinc-800">
          {!collapsed && (
            <div className="px-3 py-1">
              <div className="truncate text-sm font-medium">{me.name}</div>
              <div className="truncate text-xs text-zinc-500">{me.email}</div>
            </div>
          )}
          <button className={link({ isActive: false }) + " w-full"} onClick={toggleDark} title="Toggle dark mode">
            {dark ? <Sun size={18} /> : <Moon size={18} />}{!collapsed && <span>{dark ? "Light mode" : "Dark mode"}</span>}
          </button>
          <button className={link({ isActive: false }) + " w-full"} onClick={() => void signOut()} title="Sign out">
            <LogOut size={18} />{!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-6 lg:p-8">{children}</main>
    </div>
  );
}
