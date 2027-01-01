/**
 * Thin REST client for the host API.
 *
 * - Stores the host token in localStorage so a refresh keeps you logged in.
 * - Attaches the token as a Bearer header on every request.
 * - Throws an ApiError on non-2xx responses so callers can show the message.
 */
import type {
  CategoryWithQuestions,
  Question,
  BoardSummary,
  JackpardyBoard,
  BoardSlotWithQuestion,
  QuestionType,
  RoulettePosition,
  RouletteInnerType,
  GameChangingModifierId,
} from "@jackpardy/shared";

const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";
const TOKEN_KEY = "jackpardy.hostToken";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}
export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${SERVER_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return undefined as T;
  const data = res.headers.get("content-type")?.includes("application/json")
    ? await res.json()
    : undefined;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

// ---- Auth ----
export const api = {
  async login(password: string): Promise<void> {
    const { token } = await request<{ token: string }>("POST", "/api/auth/login", { password });
    setToken(token);
  },
  async checkAuth(): Promise<boolean> {
    try {
      await request("GET", "/api/auth/check");
      return true;
    } catch {
      return false;
    }
  },

  // ---- Library: categories ----
  listCategories: () => request<CategoryWithQuestions[]>("GET", "/api/categories"),
  createCategory: (name: string) =>
    request<CategoryWithQuestions>("POST", "/api/categories", { name }),
  renameCategory: (id: string, name: string) =>
    request("PUT", `/api/categories/${id}`, { name }),
  deleteCategory: (id: string) => request("DELETE", `/api/categories/${id}`),

  // ---- Library: questions ----
  createQuestion: (input: {
    categoryId: string;
    type: QuestionType;
    prompt: string;
    answer: string;
    mediaUrl?: string;
    defaultValue?: number;
  }) => request<Question>("POST", "/api/questions", input),
  updateQuestion: (id: string, input: Partial<Omit<Question, "id" | "createdAt" | "updatedAt">>) =>
    request<Question>("PUT", `/api/questions/${id}`, input),
  deleteQuestion: (id: string) => request("DELETE", `/api/questions/${id}`),

  // ---- Boards ----
  listBoards: () => request<BoardSummary[]>("GET", "/api/boards"),
  createBoard: (name: string) => request<BoardSummary>("POST", "/api/boards", { name }),
  getBoard: (id: string) => request<JackpardyBoard>("GET", `/api/boards/${id}`),
  renameBoard: (id: string, name: string) => request("PUT", `/api/boards/${id}`, { name }),
  deleteBoard: (id: string) => request("DELETE", `/api/boards/${id}`),

  // ---- Board slots ----
  addSlot: (
    boardId: string,
    input: {
      questionId: string;
      columnLabel: string;
      column: number;
      row: number;
      value: number;
      isDailyDouble?: boolean;
    }
  ) => request<BoardSlotWithQuestion>("POST", `/api/boards/${boardId}/slots`, input),
  updateSlot: (id: string, input: Partial<Omit<BoardSlotWithQuestion, "id" | "question">>) =>
    request<BoardSlotWithQuestion>("PUT", `/api/slots/${id}`, input),
  deleteSlot: (id: string) => request("DELETE", `/api/slots/${id}`),

  // ---- RuLEEtte positions (host content library) ----
  listRoulettePositions: () =>
    request<RoulettePosition[]>("GET", "/api/roulette/positions"),
  createRoulettePosition: (input: {
    rule: string;
    flipText?: string | null;
    innerType: RouletteInnerType;
    innerText?: string;
    modifierId?: GameChangingModifierId | null;
    order?: number;
  }) => request<RoulettePosition>("POST", "/api/roulette/positions", input),
  updateRoulettePosition: (
    id: string,
    input: Partial<{ rule: string; flipText: string | null; innerType: RouletteInnerType; innerText: string; modifierId: GameChangingModifierId | null; order: number }>
  ) => request<RoulettePosition>("PUT", `/api/roulette/positions/${id}`, input),
  deleteRoulettePosition: (id: string) =>
    request("DELETE", `/api/roulette/positions/${id}`),

  // ---- Media upload ----
  /** Upload a local media file; returns the stored URL path + detected type. */
  async uploadMedia(file: File): Promise<{ url: string; type: string }> {
    const form = new FormData();
    form.append("file", file);
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(`${SERVER_URL}/api/upload`, { method: "POST", headers, body: form });
    const data = res.headers.get("content-type")?.includes("application/json")
      ? await res.json()
      : undefined;
    if (!res.ok) throw new ApiError(res.status, data?.error ?? "Upload failed");
    return data;
  },
};

// (Media src resolution now lives in client/src/media.ts — resolveMedia/toAbsolute.)
