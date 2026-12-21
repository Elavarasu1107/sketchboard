import type { Board, BoardDetail, BoardElement, Collaborator, User } from "../types";

const TOKEN_KEY = "whiteboard_token";
const REFRESH_KEY = "whiteboard_refresh_token";
const PKCE_VERIFIER_KEY = "sketchboard_pkce_verifier";
const PKCE_STATE_KEY = "sketchboard_pkce_state";

export const IAM_PROFILE_URL = "http://192.168.10.2:8011/profile";

interface IAMTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

interface IAMMeResponse {
  user_id: string;
  email: string;
  org_id: string;
  app_id: string;
  is_platform_admin: boolean;
  roles: string[];
}

interface SsoConfig {
  iam_login_url: string;
  client_id: string;
}

let refreshPromise: Promise<string | null> | null = null;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generatePkce(): Promise<{ verifier: string; challenge: string; state: string }> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(hash));
  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = base64UrlEncode(stateBytes);
  return { verifier, challenge, state };
}

export async function startSsoLogin(): Promise<void> {
  const cfg = await request<SsoConfig>("/api/auth/sso-config");
  const { verifier, challenge, state } = await generatePkce();
  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(PKCE_STATE_KEY, state);

  const redirectUri = `${window.location.origin}/auth/callback`;
  const url = new URL(cfg.iam_login_url);
  url.searchParams.set("client_id", cfg.client_id);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  window.location.href = url.toString();
}

export async function completeSsoCallback(code: string, state: string | null): Promise<User> {
  const expectedState = sessionStorage.getItem(PKCE_STATE_KEY);
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);

  if (!verifier || (expectedState && state !== expectedState)) {
    throw new Error("Invalid SSO login state. Please try signing in again.");
  }

  const redirectUri = `${window.location.origin}/auth/callback`;
  const tokens = await request<IAMTokenResponse>("/api/auth/callback", {
    method: "POST",
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      device_info: "Sketchboard Web",
    }),
  });
  setToken(tokens.access_token, tokens.refresh_token);
  return api.me();
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setToken(token: string | null, refreshToken?: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
  if (refreshToken !== undefined) {
    if (refreshToken) {
      localStorage.setItem(REFRESH_KEY, refreshToken);
    } else {
      localStorage.removeItem(REFRESH_KEY);
    }
  }
}

export function clearTokens(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

async function tryRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const rt = getRefreshToken();
  if (!rt) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: rt }),
      });
      if (!res.ok) {
        clearTokens();
        return null;
      }
      const tokens = (await res.json()) as IAMTokenResponse;
      setToken(tokens.access_token, tokens.refresh_token);
      return tokens.access_token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function request<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  if (
    res.status === 401 &&
    !retried &&
    !path.startsWith("/api/auth/callback") &&
    !path.startsWith("/api/auth/refresh") &&
    !path.startsWith("/api/auth/sso-config")
  ) {
    const nextToken = await tryRefresh();
    if (nextToken) {
      return request<T>(path, options, true);
    }
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

function toUser(me: IAMMeResponse): User {
  return {
    id: me.user_id,
    org_id: me.org_id,
    app_id: me.app_id,
    is_platform_admin: me.is_platform_admin,
    roles: me.roles,
    email: me.email,
    username: me.email.split("@")[0] || me.user_id.slice(0, 8),
  };
}

export const api = {
  logout: async () => {
    try {
      await request("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    } finally {
      clearTokens();
    }
  },

  me: async () => {
    const me = await request<IAMMeResponse>("/api/auth/me");
    return toUser(me);
  },

  listBoards: () => request<Board[]>("/api/boards"),

  createBoard: (name: string) =>
    request<Board>("/api/boards", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  getBoard: (boardId: string, shareToken?: string | null) => {
    const qs = shareToken ? `?share_token=${encodeURIComponent(shareToken)}` : "";
    return request<BoardDetail>(`/api/boards/${boardId}${qs}`);
  },

  updateBoard: (boardId: string, payload: { name?: string; public_access?: "none" | "viewer" | "editor" }) =>
    request<Board>(`/api/boards/${boardId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteBoard: (boardId: string) =>
    request<void>(`/api/boards/${boardId}`, { method: "DELETE" }),

  addCollaborator: (boardId: string, user_id: string, role: "viewer" | "editor") =>
    request<Collaborator>(`/api/boards/${boardId}/collaborators`, {
      method: "POST",
      body: JSON.stringify({ user_id, role }),
    }),

  removeCollaborator: (boardId: string, userId: string) =>
    request<void>(`/api/boards/${boardId}/collaborators/${userId}`, {
      method: "DELETE",
    }),

  transferOwnership: (boardId: string, new_owner_id: string) =>
    request<BoardDetail>(`/api/boards/${boardId}/transfer-ownership`, {
      method: "POST",
      body: JSON.stringify({ new_owner_id }),
    }),

  importElements: (boardId: string, elements: BoardElement[], shareToken?: string | null) => {
    const qs = shareToken ? `?share_token=${encodeURIComponent(shareToken)}` : "";
    return request<BoardElement[]>(`/api/boards/${boardId}/import${qs}`, {
      method: "POST",
      body: JSON.stringify(elements),
    });
  },
};

export function buildWsUrl(boardId: string, clientId: string, shareToken?: string | null): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const params = new URLSearchParams({ client_id: clientId });
  const token = getToken();
  if (token) params.set("token", token);
  if (shareToken) params.set("share_token", shareToken);
  return `${proto}//${window.location.host}/ws/boards/${boardId}?${params.toString()}`;
}
