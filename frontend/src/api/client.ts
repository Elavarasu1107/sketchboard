import type { Board, BoardDetail, BoardElement, Collaborator, User } from "../types";

const TOKEN_KEY = "whiteboard_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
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

export const api = {
  register: (username: string, email: string, password: string) =>
    request<{ access_token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, email, password }),
    }),

  login: (username: string, password: string) =>
    request<{ access_token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  me: () => request<User>("/api/auth/me"),

  updateMe: (payload: { username?: string; email?: string }) =>
    request<User>("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  changePassword: (current_password: string, new_password: string) =>
    request<{ detail: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),

  deleteMe: (password: string) =>
    request<void>("/api/auth/me", {
      method: "DELETE",
      body: JSON.stringify({ password }),
    }),

  searchUsers: (q: string) =>
    request<Array<{ id: string; username: string; email: string }>>(
      `/api/auth/users/search?q=${encodeURIComponent(q)}`
    ),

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

  addCollaborator: (boardId: string, username_or_email: string, role: "viewer" | "editor") =>
    request<Collaborator>(`/api/boards/${boardId}/collaborators`, {
      method: "POST",
      body: JSON.stringify({ username_or_email, role }),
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
