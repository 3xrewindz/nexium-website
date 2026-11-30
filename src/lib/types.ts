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
}
