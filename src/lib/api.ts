import type {
  AdminArenaPayload,
  AdminBansPayload,
  AdminContentPayload,
  AdminNewsPost,
  AdminOverview,
  AdminShopPayload,
  AdminShopRotation,
  AdminStatusPayload,
  AdminUsersPayload,
  AdminUser,
  ArenaSeasonPayload,
  AuthResult,
  BattlePassState,
  CosmeticItem,
  CosmeticsPayload,
  DiscordConfig,
  LauncherRelease,
  LeaderboardPayload,
  RewardProfile,
  SitePayload,
  StatusPayload,
  User,
} from "./types";
import { API_BASE, clearSession, ensureAccessToken, refreshSession } from "./session";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
  retry?: boolean;
  signal?: AbortSignal;
}

export const apiUrl = (path: string): string => `${API_BASE}/api/v1${path}`;

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, auth = true, retry = true, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  if (auth) {
    const token = await ensureAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    throw new ApiError(
      error instanceof DOMException && error.name === "AbortError"
        ? "Request cancelled"
        : "The NexiumFN backend could not be reached. Check your connection and the API URL.",
      0
    );
  }

  if (response.status === 401 && auth && retry) {
    const refreshed = await refreshSession();
    if (refreshed) return request<T>(path, { ...options, retry: false });
  }

  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message =
      payload?.error ||
      payload?.message ||
      (response.status === 403
        ? "You do not have permission to do that."
        : `Request failed (${response.status})`);
    if (response.status === 401 && auth) clearSession();
    throw new ApiError(String(message), response.status, payload?.code);
  }

  return payload as T;
}

export const publicApi = {
  site: () => request<SitePayload>("/site", { auth: false }),
  status: () => request<StatusPayload>("/status", { auth: false }),
  leaderboard: (params: { limit?: number; page?: number; division?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.limit) query.set("limit", String(params.limit));
    if (params.page) query.set("page", String(params.page));
    if (params.division) query.set("division", params.division);
    return request<LeaderboardPayload>(`/leaderboards/arena?${query}`, { auth: false });
  },
  season: () => request<ArenaSeasonPayload>("/arena/season", { auth: false }),
  news: () =>
    request<{
      posts: Array<{
        id: string;
        slug: string;
        title: string;
        excerpt: string;
        cover_image?: string | null;
        category?: string;
        sort_order?: number;
        published_at: string;
      }>;
    }>(
      "/news?limit=3",
      { auth: false }
    ),
  newsPosts: (limit = 30) =>
    request<{
      posts: Array<{
        id: string;
        slug: string;
        title: string;
        excerpt: string;
        cover_image: string | null;
        category: string;
        published_at: string;
      }>;
    }>(`/news?limit=${limit}`, { auth: false }),
  newsPost: (slug: string) =>
    request<{
      post: {
        id: string;
        slug: string;
        title: string;
        excerpt: string;
        body_md: string;
        cover_image: string | null;
        category: string;
        published_at: string;
        author: string | null;
      };
    }>(`/news/${encodeURIComponent(slug)}`, { auth: false }),
};

export const authApi = {
  discordConfig: () => request<DiscordConfig>("/auth/discord/config", { auth: false }),
  exchangeDiscord: (input: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    state: string;
    remember: boolean;
  }) =>
    request<AuthResult>("/auth/discord/exchange", {
      method: "POST",
      body: { ...input, client: "web" },
      auth: false,
    }),
  launcherComplete: (code: string, state: string) =>
    request<{ ok: boolean; launcher: true; user: User }>("/auth/launcher/complete", {
      method: "POST",
      body: { code, state },
      auth: false,
    }),
  launcherCancel: (state: string, error: string) =>
    request<{ ok: boolean }>("/auth/launcher/cancel", {
      method: "POST",
      body: { state, error },
      auth: false,
    }),
  me: () => request<{ user: User }>("/auth/me"),
  logout: (refreshToken: string | null) =>
    request<{ ok: boolean }>("/auth/logout", {
      method: "POST",
      body: { refreshToken, client: "web" },
    }),
  logoutAll: () => request<{ ok: boolean }>("/auth/account/sessions", { method: "DELETE" }),
  battlePass: () => request<BattlePassState>("/battlepass"),
  claimBattlePassReward: (rewardId: string) =>
    request<{ duplicate: boolean; granted?: boolean; balance: number; reward: { name: string; tier: number } }>(
      "/battlepass/claim",
      { method: "POST", body: { rewardId } }
    ),
  rewards: () => request<RewardProfile>("/rewards/me"),
  arenaMe: () =>
    request<{
      season: { slug: string; name: string } | null;
      profile: {
        points: number;
        division: string;
        matches: number;
        wins: number;
        kills: number;
        standing: number | null;
      } | null;
    }>("/arena/me"),
};

export const adminApi = {
  overview: () => request<AdminOverview>("/admin/overview"),
  users: (search: string, limit = 50, offset = 0) => {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) query.set("search", search);
    return request<AdminUsersPayload>(`/admin/users?${query}`);
  },
  bans: () => request<AdminBansPayload>("/admin/bans"),
  updateUser: (id: string, input: { role?: string; banned?: boolean; banReason?: string }) =>
    request<{ user: AdminUser }>(`/admin/users/${id}`, { method: "PATCH", body: input }),
  deleteUser: (id: string) => request<{ ok: boolean }>(`/admin/users/${id}`, { method: "DELETE" }),
  bulkBan: (banned: boolean, reason?: string) =>
    request<{ banned: boolean; updated: number }>("/admin/users/bulk-ban", {
      method: "POST",
      body: { banned, reason },
    }),
  cosmetics: (params: { search?: string; type?: string; limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.type) query.set("type", params.type);
    query.set("limit", String(params.limit ?? 60));
    query.set("offset", String(params.offset ?? 0));
    return request<CosmeticsPayload>(`/admin/cosmetics?${query}`);
  },
  releases: () => request<{ releases: LauncherRelease[] }>("/admin/releases"),
  createRelease: (input: {
    version: string;
    downloadUrl: string;
    sha256: string;
    notes?: string;
    sizeBytes?: number;
    publish?: boolean;
  }) => request<{ release: LauncherRelease }>("/admin/releases", { method: "POST", body: input }),
  publishRelease: (id: string) =>
    request<{ ok: boolean }>(`/admin/releases/${id}/publish`, { method: "POST" }),
  grantCosmetics: (userId: string, input: { templateIds?: string[]; all?: boolean; types?: string[] }) =>
    request<{ user: string; requested: number; granted: number; skipped: number; totalOwned: number }>(
      `/admin/users/${userId}/cosmetics`,
      { method: "POST", body: input }
    ),
  content: () => request<AdminContentPayload>("/admin/content"),
  shop: () => request<AdminShopPayload>("/admin/shop"),
  createShopDraft: () => request<{ draft: AdminShopRotation }>("/admin/shop/draft", { method: "POST" }),
  discardShopDraft: () => request<{ ok: boolean }>("/admin/shop/draft", { method: "DELETE" }),
  addShopItem: (input: {
    templateId: string;
    name: string;
    section: "daily" | "weekly";
    price: number;
    rarity?: string;
    image?: string;
  }) =>
    request<{ item: unknown; draft: AdminShopRotation }>("/admin/shop/items", {
      method: "POST",
      body: input,
    }),
  resolveShopCosmetic: (templateId: string) =>
    request<{ item: CosmeticItem }>(`/admin/shop/resolve?templateId=${encodeURIComponent(templateId)}`),
  updateShopItem: (
    id: string,
    input: Partial<{ name: string; section: "daily" | "weekly"; price: number; rarity: string; image: string }>
  ) =>
    request<{ item: unknown; draft: AdminShopRotation }>(`/admin/shop/items/${id}`, {
      method: "PATCH",
      body: input,
    }),
  removeShopItem: (id: string) =>
    request<{ ok: boolean; draft: AdminShopRotation }>(`/admin/shop/items/${id}`, { method: "DELETE" }),
  publishShop: (input: { notes?: string; title?: string } = {}) =>
    request<{ published: AdminShopRotation; webhook: { ok: boolean; skipped?: boolean; error?: string } }>(
      "/admin/shop/publish",
      { method: "POST", body: input }
    ),
  status: () => request<AdminStatusPayload>("/admin/status"),
  arena: () => request<AdminArenaPayload>("/admin/arena"),
  leaderboard: () =>
    request<{
      season: { id: string; slug: string; name: string };
      total: number;
      entries: Array<{
        position: number;
        userId: string;
        username: string;
        displayName: string;
        points: number;
        highestPoints: number;
        division: string;
        matches: number;
        wins: number;
        kills: number;
      }>;
    }>("/admin/leaderboard"),
  updateLeaderboard: (
    userId: string,
    input: { points: number; wins: number; kills: number; matches: number }
  ) =>
    request<{ profile: Record<string, unknown> }>(`/admin/leaderboard/${userId}`, {
      method: "PATCH",
      body: input,
    }),
  updateSetting: (key: "site" | "game_build" | "downloads", value: Record<string, unknown>) =>
    request<{ setting: { key: string; value: Record<string, unknown> } }>(`/admin/settings/${key}`, {
      method: "PATCH",
      body: { value },
    }),
  updateArenaRules: (rules: Record<string, unknown>) =>
    request<{ season: Record<string, unknown> }>("/admin/arena/rules", {
      method: "PATCH",
      body: { rules },
    }),
  rotateSeason: (input: { slug: string; name: string }) =>
    request<{ season: Record<string, unknown> }>("/admin/arena/rotate", { method: "POST", body: input }),
  createNews: (input: {
    title: string;
    slug?: string;
    excerpt?: string;
    body_md?: string;
    coverImage?: string;
    category?: string;
    sortOrder?: number;
    publishedAt?: string;
    isPublished?: boolean;
  }) => request<{ post: AdminNewsPost }>("/admin/news", { method: "POST", body: input }),
  updateNews: (
    id: string,
    input: Partial<{
      title: string;
      excerpt: string;
      body_md: string;
      coverImage: string;
      category: string;
      sortOrder: number;
      publishedAt: string;
      isPublished: boolean;
    }>
  ) =>
    request<{ post: AdminNewsPost }>(`/admin/news/${id}`, { method: "PATCH", body: input }),
  deleteNews: (id: string) => request<{ ok: boolean }>(`/admin/news/${id}`, { method: "DELETE" }),
  triageError: (id: string, status: "open" | "triaged" | "fixed" | "ignored") =>
    request<{ report: { id: string; status: string } }>(`/admin/errors/${id}`, {
      method: "PATCH",
      body: { status },
    }),
};
