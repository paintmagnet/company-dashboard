import { Component, type ReactNode } from "react";

/** Shows what went wrong instead of a blank page or an endless "Loading…" when the backend fails. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    const server = /Server Error/i.test(this.state.error.message);
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <div className="card max-w-md p-6 text-center">
          <h1 className="text-lg font-semibold">
            {server ? "The dashboard's server is not answering" : "Something went wrong"}
          </h1>
          <p className="mt-2 text-sm text-zinc-500">
            {server
              ? "The backend (Supabase) returned an error. Your data is safe. Try again in a minute; if it keeps happening, the owner can check the Supabase dashboard."
              : this.state.error.message}
          </p>
          <button className="btn mt-4" onClick={() => window.location.reload()}>Try again</button>
        </div>
      </div>
    );
  }
}
