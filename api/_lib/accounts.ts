import crypto, { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { withTransaction } from "./db.js";
import athenaTemplate from "./templates/athena.json" with { type: "json" };
import commonCoreTemplate from "./templates/common_core.json" with { type: "json" };
import metadataTemplate from "./templates/metadata.json" with { type: "json" };
import outpost0Template from "./templates/outpost0.json" with { type: "json" };
import theater0Template from "./templates/theater0.json" with { type: "json" };
import peopleTemplate from "./templates/collection_book_people0.json" with { type: "json" };
import schematicsTemplate from "./templates/collection_book_schematics0.json" with { type: "json" };

type JsonObject = Record<string, unknown>;

function stamp(template: JsonObject, accountId: string): JsonObject {
  const now = new Date().toISOString();
  return {
    ...structuredClone(template),
    accountId,
    _id: randomUUID(),
    Created: now,
    Updated: now,
  };
}

function gameDocuments(accountId: string, input: {
  email: string;
  username: string;
  passwordHash: string;
  discordId: string | null;
}) {
  const athena = stamp(athenaTemplate as JsonObject, accountId);
  const commonCore = stamp(commonCoreTemplate as JsonObject, accountId);
  const metadata = stamp(metadataTemplate as JsonObject, accountId);
  const outpost0 = stamp(outpost0Template as JsonObject, accountId);
  const theater0 = stamp(theater0Template as JsonObject, accountId);
  const people = stamp(peopleTemplate as JsonObject, accountId);
  const schematics = stamp(schematicsTemplate as JsonObject, accountId);

  const gameUser = {
    _id: accountId,
    accountId,
    email: input.email,
    username: input.username,
    password: input.passwordHash,
    discordId: input.discordId || "",
    banned: false,
    hasFL: false,
  };

  const gameAccount = {
    _id: accountId,
    accountId,
    discordId: input.discordId || "",
    banned: false,
    athena,
    common_core: commonCore,
    metadata,
    outpost0,
    theater0,
    collection_book_people0: people,
    collection_book_schematics0: schematics,
    optOutOfPublicLeaderboards: false,
    accessToken: [],
    refreshToken: [],
    clientToken: [],
    stats: {
      solos: { wins: 0, kills: 0, matchplayed: 0 },
      duos: { wins: 0, kills: 0, matchplayed: 0 },
      squad: { wins: 0, kills: 0, matchplayed: 0 },
      ltm: { wins: 0, kills: 0, matchplayed: 0 },
    },
    profilerevision: 1,
    baseRevision: 0,
    RVN: 1,
  };

  const friends = {
    _id: accountId,
    accountId,
    friends: { accepted: [], incoming: [], outgoing: [], blocked: [] },
  };

  return [
    ["Users", gameUser],
    ["Accounts", gameAccount],
    ["Friends", friends],
  ] as const;
}

/** Creates the platform account and game document records atomically. */
export async function createAccount(input: {
  email: string;
  username: string;
  passwordHash: string;
  role?: "player" | "moderator" | "admin";
  displayName?: string;
  discordId?: string | null;
  passwordSet?: boolean;
}): Promise<{ id: string; accountId: string }> {
  const accountId = randomUUID();
  const id = randomUUID();
  const documents = gameDocuments(accountId, {
    email: input.email,
    username: input.username,
    passwordHash: input.passwordHash,
    discordId: input.discordId || null,
  });

  await withTransaction(async (client: PoolClient) => {
    await client.query(
      `INSERT INTO users
         (id, account_id, email, username, password_hash, role, display_name,
          discord_id, discord_linked_at, password_set)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        accountId,
        input.email,
        input.username,
        input.passwordHash,
        input.role || "player",
        input.displayName || input.username,
        input.discordId || null,
        input.discordId ? new Date() : null,
        input.passwordSet !== false,
      ]
    );
    await client.query(`INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
    for (const mode of ["solos", "duos", "squad", "ltm"]) {
      await client.query(
        `INSERT INTO player_stats (user_id, mode) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [id, mode]
      );
    }
    for (const [collection, document] of documents) {
      await client.query(
        `INSERT INTO game_documents (collection, id, data) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [collection, accountId, JSON.stringify(document)]
      );
    }
  });

  return { id, accountId };
}

export async function syncDiscordDocument(
  accountId: string,
  discordId: string,
  email: string
): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE game_documents
          SET data = jsonb_set(jsonb_set(data, '{discordId}', to_jsonb($2::text), true),
                               '{email}', to_jsonb($3::text), true),
              updated_at = now()
        WHERE collection = 'Users' AND id = $1`,
      [accountId, discordId, email]
    );
    await client.query(
      `UPDATE game_documents
          SET data = jsonb_set(data, '{discordId}', to_jsonb($2::text), true),
              updated_at = now()
        WHERE collection = 'Accounts' AND id = $1`,
      [accountId, discordId]
    );
  });
}

export async function uniqueUsername(candidate: string, taken: (name: string) => Promise<boolean>): Promise<string> {
  const cleaned = String(candidate || "").replace(/[^A-Za-z0-9_.]/g, "").slice(0, 12);
  const base = cleaned.length >= 3 ? cleaned : `Player${crypto.randomInt(1000, 9999)}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const name = attempt === 0 ? base : `${base.slice(0, 12)}${attempt}`;
    if (!(await taken(name))) return name;
  }
  throw new Error("Could not allocate a username for this Discord account");
}
