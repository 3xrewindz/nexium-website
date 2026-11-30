export type Role = "player" | "moderator" | "admin";

export interface User {
  id: string;
  accountId: string;
  email: string;
  username: string;
  displayName: string;
  role: Role;
  banned: boolean;
  banReason: string | null;
  bio?: string;
  country?: string | null;
  avatarUrl: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  discordLinked: boolean;
  discordId?: string | null;
  passwordSet?: boolean;
}

export interface SiteSettings {
  name: string;
  tagline: string;
  discordUrl: string;
  supportEmail: string;
  maintenance: boolean;
  registrationOpen: boolean;
}

export interface GameBuild {
  version?: string;
  cl?: string;
  build?: string;
  [key: string]: unknown;
}

export interface SitePayload {
  site: SiteSettings;
  gameBuild: GameBuild | null;
  downloads: Record<string, unknown> | null;
  launcher: {
    version: string;
    channel: string;
    notes: string;
    download_url: string;
    sha256: string;
    size_bytes: number;
    published_at: string;
  } | null;
}

export interface StatusPayload {
  status: "online" | "degraded" | string;
  maintenance: boolean;
  registeredPlayers: number;
  onlinePlayers: number;
  arenaMatchesLast24h: number;
  launcherVersion: string | null;
  gameBuild: string;
  checkedAt: string;
}

export interface DivisionMeta {
  key: string;
  name: string;
  minPoints?: number;
  color?: string;
  [key: string]: unknown;
}

export interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  country: string | null;
  points: number;
  highestPoints: number;
  division: string;
  matches: number;
  wins: number;
  kills: number;
  divisionMeta?: DivisionMeta;
}

export interface LeaderboardPayload {
  season: { slug: string; name: string };
  page: number;
  limit: number;
  total: number;
  entries: LeaderboardEntry[];
}

export interface ArenaSeasonPayload {
  season: { id: string; slug: string; name: string; startsAt: string; endsAt: string | null };
  rules: Record<string, unknown>;
  divisions: DivisionMeta[];
}

export interface AdminOverview {
  users: number;
  banned: number;
  arenaMatches24h: number;
  openErrorReports: number;
  activeServers: number;
  season: { slug: string; name: string } | null;
  uptimeSeconds: number;
}

export interface AdminUser {
  id: string;
  account_id: string;
  email: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  discord_id: string | null;
  role: Role;
  banned: boolean;
  ban_reason: string | null;
  created_at: string;
  last_login_at: string | null;
  /** True for the server-side Discord administrator allowlist. */
  protected?: boolean;
}

export interface AdminNewsPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  body_md: string;
  cover_image: string | null;
  category: string;
  is_published: boolean;
  published_at: string;
  created_at?: string;
}

export interface AdminContentPayload {
  site: Record<string, unknown>;
  gameBuild: Record<string, unknown>;
  downloads: Record<string, unknown>;
  news: AdminNewsPost[];
  releases: Array<Pick<LauncherRelease, "id" | "version" | "channel" | "is_current" | "published_at">>;
  season: { id: string; slug: string; name: string; rules: Record<string, unknown> } | null;
}

export interface AdminArenaPayload {
  season:
    | {
        id: string;
        slug: string;
        name: string;
        starts_at: string;
        ends_at: string | null;
        is_active: boolean;
        rules: Record<string, unknown>;
      }
    | null;
  recentMatches: Array<{
    id: string;
    user_id: string;
    username: string;
    placement: number;
    eliminations: number;
    points_delta: number;
    points_after: number;
    division_after: string;
    created_at: string;
  }>;
}

export interface AdminStatusPayload {
  database: { ok: boolean; latencyMs: number; error?: string };
  counts: { users: number; sessions: number; arena: number };
  activeServers: Array<{
    session_key: string;
    name: string;
    playlist: string;
    region: string;
    players: number;
    max_players: number;
    state: string;
    last_heartbeat_at: string;
  }>;
  recentErrors: Array<{
    id: string;
    source: string;
    message: string;
    status: string;
    created_at: string;
  }>;
  launcher: { version: string; channel: string; is_current: boolean } | null;
  gameBuild: Record<string, unknown> | null;
  runtime: { platform: string; node: string; functionUptimeSeconds: number };
  checkedAt: string;
}

export interface AdminUsersPayload {
  users: AdminUser[];
  total: number;
}

export interface AdminBansPayload {
  users: AdminUser[];
  total: number;
}

export interface CosmeticItem {
  templateId: string;
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  rarity: string | null;
  series: string | null;
  icon: string | null;
  chapter: number | null;
  season: number | null;
}

export interface CosmeticsPayload {
  total: number;
  catalogSize: number;
  types: string[];
  items: CosmeticItem[];
}

export interface LauncherRelease {
  id: string;
  channel: string;
  version: string;
  notes: string;
  download_url: string;
  sha256: string;
  size_bytes: number;
  is_current: boolean;
  published_at: string;
}

export interface AuthResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
  user: User;
  created?: boolean;
  linked?: boolean;
}

export interface DiscordConfig {
  enabled: boolean;
  clientId: string | null;
  redirectUri: string;
  webRedirectUri: string | null;
  scopes: string[];
  pkce: boolean;
  secretConfigured: boolean;
  /** Server-issued state, also stored in an HttpOnly cookie for validation. */
  state?: string | null;
}
