import type { Request } from "express";
import { query } from "./db.js";
import {
  generateRefreshToken,
  loadUserById,
  requestIp,
  signAccessToken,
} from "./security.js";

/**
 * Creates a revocable platform session. Shared by the website password/Discord
 * flows and the launcher OAuth handoff so both issue the same session type.
 */
export async function createSession(
  userId: string,
  req: Request,
  remember: boolean
): Promise<{ accessToken: string; refreshToken: string; expiresAt: Date }> {
  const user = await loadUserById(userId);
  if (!user) throw new Error("User disappeared while creating session");
  const days = remember ? 30 : 7;
  const expiresAt = new Date(Date.now() + days * 864e5);
  const { token, hash } = generateRefreshToken();
  await query(
    `INSERT INTO sessions (user_id, refresh_hash, user_agent, ip, device_name, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      userId,
      hash,
      String(req.headers["user-agent"] || "").slice(0, 500),
      requestIp(req),
      String(req.headers["x-ogfn-device"] || "").slice(0, 100),
      expiresAt,
    ]
  );
  return { accessToken: signAccessToken(user), refreshToken: token, expiresAt };
}
