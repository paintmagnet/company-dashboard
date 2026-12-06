import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuthActions } from "@convex-dev/auth/react";
import { KeyRound, LogOut, Moon, PanelLeft, Plug, Sun } from "lucide-react";
import { PAGES, hueFor } from "../lib/pages";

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

  const items = [
    ...pages.map((p) => ({ to: p.path, label: p.label, Icon: p.icon })),
    ...(me.role === "owner" ? [
          { to: "/connections", label: "Connections", Icon: Plug },
          { to: "/access", label: "Access", Icon: KeyRound },
        ] : []),
  ];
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
        <nav className="flex-1 space-y-1 px-2">
          {items.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className={link} title={label}>
              <Icon size={18} className="shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
            </NavLink>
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
