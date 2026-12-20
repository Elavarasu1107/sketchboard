import { useEffect, useState } from "react";
import { api, clearTokens, getToken } from "./api/client";
import { AuthPage } from "./pages/AuthPage";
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

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [route, setRoute] = useState(getInitialRoute);

  useEffect(() => {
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

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading Sketchboard...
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
    return <AuthPage onAuth={(u) => setUser(u)} />;
  }

  return (
    <DashboardPage
      user={user}
      onOpenBoard={(id) => openBoard(id)}
      onLogout={handleLogout}
      onUserUpdated={(updated) => setUser(updated)}
    />
  );
}

export default App;
