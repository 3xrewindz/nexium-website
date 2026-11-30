import crypto from "node:crypto";
import { one, query } from "./db.js";
import { createAccount, syncDiscordDocument, uniqueUsername } from "./accounts.js";
import { hashPassword, loadUserById, type UserRow } from "./security.js";
import { ValidationError } from "./validate.js";

export interface DiscordIdentity {
  id: string;
  username: string;
  globalName: string | null;
  email: string | null;
  verified: boolean;
  avatar: string | null;
}

export async function findDiscordUser(profile: Pick<DiscordIdentity, "id" | "email">): Promise<UserRow | null> {
  const byDiscord = await one<UserRow>(`SELECT * FROM users WHERE discord_id = $1 AND deleted_at IS NULL`, [
    profile.id,
  ]);
  if (byDiscord) return byDiscord;
  if (!profile.email) return null;
  const byEmail = await one<UserRow>(`SELECT * FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL`, [
    profile.email,
  ]);
  if (!byEmail) return null;
  if (byEmail.discord_id && byEmail.discord_id !== profile.id) {
    throw new ValidationError("That email is linked to a different Discord account");
  }
  await query(
    `UPDATE users SET discord_id = $2, discord_linked_at = now(), updated_at = now() WHERE id = $1`,
    [byEmail.id, profile.id]
  );
  await syncDiscordDocument(byEmail.account_id, profile.id, byEmail.email);
  return loadUserById(byEmail.id);
}

/**
 * Resolves the one Nexium account for a verified Discord profile. Existing
 * accounts are matched by Discord id first and email second; only a genuinely
 * new Discord identity creates a new account. There is no launcher-only store.
 */
export async function resolveDiscordUser(
  profile: DiscordIdentity
): Promise<{ user: UserRow; created: boolean }> {
  let user = await findDiscordUser(profile);
  let created = false;
  if (!user) {
    const username = await uniqueUsername(profile.globalName || profile.username, async (name) =>
      Boolean(await one(`SELECT 1 FROM users WHERE lower(username) = lower($1)`, [name]))
    );
    const passwordHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
    const account = await createAccount({
      email: profile.email!,
      username,
      passwordHash,
      displayName: profile.globalName || profile.username,
      discordId: profile.id,
      passwordSet: false,
    });
    user = await loadUserById(account.id);
    created = true;
  }
  if (!user) throw new Error("Discord account could not be resolved");
  return { user, created };
}
