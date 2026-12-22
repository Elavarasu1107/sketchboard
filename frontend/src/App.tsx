import { PenTool, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { api, clearTokens, completeSsoCallback, getToken, startSsoLogin } from "./api/client";
import { ToastProvider } from "./components/ui/Toast";
import { DashboardPage } from "./pages/DashboardPage";
import { EditorPage } from "./pages/EditorPage";
import type { User } from "./types";

function getInitialRoute() {
  const params = new URLSearchParams(window.location.search);
  return {
    boardId: params.get("board"),
    shareToken: params.get("share"),
  };
}

function AppContent() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [ssoError, setSsoError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const [route, setRoute] = useState(getInitialRoute);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname === "/auth/callback") {
      const code = params.get("code");
      const state = params.get("state");
      if (!code) {
        setSsoError("Missing authorization code from IAM.");
        setCheckingAuth(false);
        return;
      }
      completeSsoCallback(code, state)
        .then((u) => {
          setUser(u);
          window.history.replaceState({}, "", "/");
          setRoute({ boardId: null, shareToken: null });
        })
        .catch((err) => {
          clearTokens();
          setSsoError(err instanceof Error ? err.message : "SSO sign-in failed.");
          window.history.replaceState({}, "", "/");
        })
        .finally(() => setCheckingAuth(false));
      return;
    }

    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    api
      .me()
      .then((u) => setUser(u))
      .catch(() => clearTokens())
      .finally(() => setCheckingAuth(false));
  }, []);

  const openBoard = (boardId: string, shareToken?: string | null) => {
    const url = new URL(window.location.href);
    url.searchParams.set("board", boardId);
    if (shareToken) url.searchParams.set("share", shareToken);
    else url.searchParams.delete("share");
    window.history.pushState({}, "", url.toString());
    setRoute({ boardId, shareToken: shareToken ?? null });
  };

  const goDashboard = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("board");
    url.searchParams.delete("share");
    window.history.pushState({}, "", url.toString());
    setRoute({ boardId: null, shareToken: null });
  };

  const handleLogout = () => {
    api.logout().catch(() => {});
    clearTokens();
    setUser(null);
    goDashboard();
  };

  const handleSsoSignIn = () => {
    setSsoError(null);
    setRedirecting(true);
    startSsoLogin().catch((err) => {
      setRedirecting(false);
      setSsoError(err instanceof Error ? err.message : "Could not connect to IAM.");
    });
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 text-sm text-slate-500">
        <div className="h-8 w-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
        <span>Loading Sketchboard...</span>
      </div>
    );
  }

  // Allow direct share-link access even without login
  if (route.boardId && (user || route.shareToken)) {
    return (
      <EditorPage
        boardId={route.boardId}
        shareToken={route.shareToken}
        onBack={() => {
          if (user) goDashboard();
          else setRoute({ boardId: null, shareToken: null });
        }}
      />
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 p-4">
        <div className="w-full max-w-sm rounded-2xl bg-white shadow-xl border border-slate-200/80 p-7 text-center space-y-5">
          <div className="mx-auto h-11 w-11 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-200">
            <PenTool className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Sketchboard</h1>
            <p className="text-xs text-slate-500 mt-1">
              Real-time collaborative infinite canvas. Sign in centrally using your IAM account.
            </p>
          </div>
          {ssoError && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 text-left"
            >
              {ssoError}
            </div>
          )}
          <button
            type="button"
            onClick={handleSsoSignIn}
            disabled={redirecting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition"
          >
            <ShieldCheck className="h-4 w-4" />
            {redirecting ? "Redirecting to IAM…" : "Sign in with IAM"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <DashboardPage
      user={user}
      onOpenBoard={(id) => openBoard(id)}
      onLogout={handleLogout}
    />
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}

export default App;
