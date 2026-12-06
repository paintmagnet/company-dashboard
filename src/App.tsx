import { useConvexAuth, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { Navigate, Route, Routes } from "react-router-dom";
import { api } from "../convex/_generated/api";
import Shell from "./components/Shell";
import { PAGES } from "./lib/pages";
import Access from "./pages/Access";
import AdsPage from "./pages/AdsPage";
import ClaimOwner from "./pages/ClaimOwner";
import CalendarPage from "./pages/CalendarPage";
import ClientsPage from "./pages/ClientsPage";
import Connections from "./pages/Connections";
import HiringPage from "./pages/HiringPage";
import Login from "./pages/Login";
import OverviewPage from "./pages/OverviewPage";
import SalesPage from "./pages/SalesPage";
import SettersPage from "./pages/SettersPage";

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-full items-center justify-center p-6">{children}</div>;
}

export default function App() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const needsOwner = useQuery(api.users.needsOwner);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const { signOut } = useAuthActions();

  if (isLoading || needsOwner === undefined) {
    return <Centered><div className="text-sm text-zinc-500">Loading…</div></Centered>;
  }
  if (!isAuthenticated) return needsOwner ? <ClaimOwner /> : <Login />;
  if (me === undefined) {
    return <Centered><div className="text-sm text-zinc-500">Loading…</div></Centered>;
  }
  if (me === null) {
    return (
      <Centered>
        <div className="card max-w-sm p-6 text-center">
          <h1 className="text-lg font-semibold">You're not on the team roster</h1>
          <p className="mt-2 text-sm text-zinc-500">This login has no access. Ask the owner to turn it on.</p>
          <button className="btn mt-4" onClick={() => void signOut()}>Sign out</button>
        </div>
      </Centered>
    );
  }

  const allowed = PAGES.filter((p) => me.pages.includes(p.key));
  const home = allowed[0]?.path ?? (me.role === "owner" ? "/access" : null);

  return (
    <Shell me={me} pages={allowed}>
      <Routes>
        {allowed.map((p) => (
          <Route
            key={p.key}
            path={p.path + "/*"}
            element={
              p.key === "overview" ? (
                <OverviewPage isOwner={me.role === "owner"} firstName={me.name.split(" ")[0]} />
              ) : p.key === "clients" ? (
                <ClientsPage isOwner={me.role === "owner"} />
              ) : p.key === "hiring" ? (
                <HiringPage isOwner={me.role === "owner"} />
              ) : p.key === "sales" ? (
                <SalesPage isOwner={me.role === "owner"} />
              ) : p.key === "setters" ? (
                <SettersPage isOwner={me.role === "owner"} />
              ) : p.key === "ads" ? (
                <AdsPage isOwner={me.role === "owner"} />
              ) : (
                <CalendarPage
                  key={p.key}
                  kind={p.key === "agency-calendar" ? "agency" : "client"}
                  isOwner={me.role === "owner"}
                />
              )
            }
          />
        ))}
        {me.role === "owner" && <Route path="/access" element={<Access />} />}
        {me.role === "owner" && <Route path="/connections" element={<Connections />} />}
        <Route
          path="*"
          element={
            home ? <Navigate to={home} replace /> : (
              <div className="card p-6 text-sm text-zinc-500">No pages have been shared with you yet.</div>
            )
          }
        />
      </Routes>
    </Shell>
  );
}
