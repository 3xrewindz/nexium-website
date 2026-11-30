import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import { one, query } from "./db.js";
import { isAdminDiscordId, isProduction } from "./config.js";

export const BCRYPT_ROUNDS = 12;

export type Role = "player" | "moderator" | "admin";

export interface UserRow {
  id: string;
  account_id: string;
  email: string;
  username: string;
  display_name: string | null;
  role: Role;
  banned: boolean;
  ban_reason: string | null;
  bio: string;
  country: string | null;
  avatar_url: string | null;
  created_at: Date;
  last_login_at: Date | null;
  password_hash: string;
  discord_id: string | null;
  discord_linked_at: Date | null;
  password_set: boolean;
  deleted_at: Date | null;
}

export interface AuthUser {
  id: string;
  accountId: string;
  username: string;
  email: string;
  role: Role;
  banned: boolean;
  displayName: string;
  discordId: string | null;
  isAdmin: boolean;
}

interface AccessPayload {
  sub: string;
  aid: string;
  un: string;
  role: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

export function platformSecret(): string {
  const secret = process.env.PLATFORM_JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("PLATFORM_JWT_SECRET must be at least 32 characters");
  return secret;
}

/**
 * Owners come from the deployment allowlist. The separate Discord whitelist is
 * persisted in admin_whitelist and is synchronised into users.role by
 * ensureAdminRoleFor; requireAdmin re-checks both sources on every request.
 */
export function effectiveRole(row: Pick<UserRow, "role" | "discord_id">): Role {
  if (isAdminDiscordId(row.discord_id)) return "admin";
  return row.role;
}

/** The revocable website administrator whitelist, separate from the owners. */
export async function isWhitelistedAdmin(discordId: string | null | undefined): Promise<boolean> {
  if (!discordId || !/^\d{16,21}$/.test(discordId)) return false;
  const row = await one(
    `SELECT 1 FROM admin_whitelist WHERE discord_id = $1 AND revoked_at IS NULL`,
    [discordId]
  );
  return Boolean(row);
}

/** Server-side authority check: permanent owners or an active whitelist row. */
export async function isActiveAdminDiscordId(discordId: string | null | undefined): Promise<boolean> {
  if (isAdminDiscordId(discordId)) return true;
  return isWhitelistedAdmin(discordId);
}

export function toAuthUser(row: UserRow): AuthUser {
  const role = effectiveRole(row);
  return {
    id: row.id,
    accountId: row.account_id,
    username: row.username,
    email: row.email,
    role,
    banned: row.banned,
    displayName: row.display_name || row.username,
    discordId: row.discord_id,
    isAdmin: role === "admin",
  };
}

export function publicUser(row: UserRow) {
  return {
    id: row.id,
    accountId: row.account_id,
    email: row.email,
    username: row.username,
    displayName: row.display_name || row.username,
    role: effectiveRole(row),
    banned: row.banned,
    banReason: row.ban_reason,
    bio: row.bio,
    country: row.country,
    avatarUrl: row.avatar_url,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    discordLinked: Boolean(row.discord_id),
    discordId: row.discord_id,
    passwordSet: row.password_set !== false,
  };
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAccessToken(user: UserRow): string {
  const payload: AccessPayload = {
    sub: user.id,
    aid: user.account_id,
    un: user.username,
    role: effectiveRole(user),
  };
  return jwt.sign(payload, platformSecret(), {
    expiresIn: (process.env.ACCESS_TOKEN_TTL || "20m") as SignOptions["expiresIn"],
    issuer: "ogfn",
    audience: "ogfn-platform",
  });
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function generateRefreshToken(): { token: string; hash: string } {
  const token = crypto.randomBytes(48).toString("base64url");
  return { token, hash: sha256(token) };
}

export function requestIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return String(first || req.ip || "").split(",")[0].trim();
}

export async function loadUserById(id: string): Promise<UserRow | null> {
  return one<UserRow>(`SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL`, [id]);
}

export async function ensureAdminRoleFor(user: UserRow): Promise<UserRow> {
  const shouldBeAdmin = await isActiveAdminDiscordId(user.discord_id);
  if (shouldBeAdmin && user.role !== "admin") {
    await query(`UPDATE users SET role = 'admin', updated_at = now() WHERE id = $1`, [user.id]);
    return (await loadUserById(user.id)) ?? { ...user, role: "admin" };
  }
  // A stale admin flag must never grant access after the allowlist changes.
  if (!shouldBeAdmin && user.role === "admin") {
    await query(`UPDATE users SET role = 'player', updated_at = now() WHERE id = $1`, [user.id]);
    return (await loadUserById(user.id)) ?? { ...user, role: "player" };
  }
  return user;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.toLowerCase().startsWith("bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  try {
    const payload = jwt.verify(header.slice(7), platformSecret(), {
      issuer: "ogfn",
      audience: "ogfn-platform",
    }) as AccessPayload;
    const user = await loadUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: "Account no longer exists" });
      return;
    }
    if (user.banned) {
      res.status(403).json({ error: user.ban_reason || "This account is banned" });
      return;
    }
    req.auth = toAuthUser(await ensureAdminRoleFor(user));
    next();
  } catch (error) {
    if ((error as Error).name === "TokenExpiredError") {
      res.status(401).json({ error: "Access token expired", code: "token_expired" });
      return;
    }
    res.status(401).json({ error: "Invalid access token" });
  }
}

/** Reloads the account and re-checks owners plus the active whitelist every time. */
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireAuth(req, res, async () => {
    const active = req.auth ? await isActiveAdminDiscordId(req.auth.discordId) : false;
    if (!req.auth || !active) {
      res.status(403).json({ error: "Administrator access required" });
      return;
    }
    next();
  });
}

export function requireSameOrigin(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (origin && !(process.env.CORS_ORIGINS || "").split(",").map((value) => value.trim()).includes(origin)) {
    res.status(403).json({ error: "Origin not allowed" });
    return;
  }
  next();
}

const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(options: { windowMs: number; max: number; key?: (req: Request) => string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.path}:${options.key ? options.key(req) : requestIp(req)}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > options.max) {
      res.setHeader("Retry-After", Math.ceil((bucket.resetAt - now) / 1000));
      res.status(429).json({ error: "Too many requests. Try again in a moment." });
      return;
    }
    next();
  };
}

export function noStore(res: Response): void {
  res.setHeader("Cache-Control", "private, no-store");
}

export function assertProductionSecrets(): void {
  if (!isProduction()) return;
  const problems: string[] = [];
  if (!process.env.DATABASE_URL) problems.push("DATABASE_URL");
  if (!process.env.PLATFORM_JWT_SECRET || process.env.PLATFORM_JWT_SECRET.length < 32) {
    problems.push("PLATFORM_JWT_SECRET (32+ characters)");
  }
  if (problems.length) throw new Error(`Missing production configuration: ${problems.join(", ")}`);
}
