import { randomUUID } from "node:crypto";
import rewardsFile from "./battlepass.json" with { type: "json" };
import { one, query, withTransaction } from "./db.js";
import { cosmeticsCatalog } from "./cosmetics.js";
import { ClientError } from "./validate.js";

export const BATTLE_PASS_SEASON = 12;
export const BATTLE_PASS_XP_PER_TIER = 2500;
const MAX_LEVEL = 100;

interface RawReward {
  key: string;
  track: "free" | "paid";
  tier: number;
  templateId: string;
  quantity: number;
}

interface RewardView extends RawReward {
  name: string;
  icon: string | null;
  claimed: boolean;
  claimable: boolean;
}

function humanize(templateId: string, quantity: number): string {
  if (/^Currency:/i.test(templateId)) return `${quantity.toLocaleString("en-GB")} V-Bucks`;
  const raw = templateId.split(":").slice(1).join(":") || templateId;
  const words = raw
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[_\s]+/)
    .filter((part) => part && !/^(cid|bid|eid|lsid|pickaxe|glider|wrap|musicpack|spid|emoji|id|s\d+|\d+)$/i.test(part));
  const name = words
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
    .trim();
  return name || raw;
}

function balanceFrom(commonCore: any): number {
  const items = commonCore?.items;
  if (!items || typeof items !== "object") return 0;
  const key = Object.keys(items).find((candidate) => candidate.toLowerCase() === "currency:mtxpurchased");
  const value = Number(key ? items[key]?.quantity : 0);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function setBalance(commonCore: any, balance: number): void {
  commonCore.items = commonCore.items && typeof commonCore.items === "object" ? commonCore.items : {};
  const key =
    Object.keys(commonCore.items).find((candidate) => candidate.toLowerCase() === "currency:mtxpurchased") ||
    "Currency:MtxPurchased";
  commonCore.items[key] = {
    ...(commonCore.items[key] || {}),
    templateId: commonCore.items[key]?.templateId || "Currency:MtxPurchased",
    attributes: { ...(commonCore.items[key]?.attributes || {}), platform: commonCore.items[key]?.attributes?.platform || "EpicPC" },
    quantity: balance,
  };
  commonCore.rvn = Number(commonCore.rvn || 0) + 1;
  commonCore.commandRevision = Number(commonCore.commandRevision || 0) + 1;
  commonCore.Updated = new Date().toISOString();
}

function levelForXp(totalXp: number): number {
  return Math.min(MAX_LEVEL, 1 + Math.floor(Math.max(0, totalXp) / BATTLE_PASS_XP_PER_TIER));
}

function applyBattlePassProfile(account: any, totalXp: number): void {
  if (!account.athena) return;
  account.athena.stats = account.athena.stats || {};
  account.athena.stats.attributes = account.athena.stats.attributes || {};
  const level = levelForXp(totalXp);
  account.athena.stats.attributes.book_purchased = true;
  account.athena.stats.attributes.book_level = level;
  account.athena.stats.attributes.book_xp = level >= MAX_LEVEL ? 0 : totalXp % BATTLE_PASS_XP_PER_TIER;
  account.athena.stats.attributes.season_num = BATTLE_PASS_SEASON;
  account.athena.rvn = Number(account.athena.rvn || 0) + 1;
  account.athena.commandRevision = Number(account.athena.commandRevision || 0) + 1;
  account.athena.Updated = new Date().toISOString();
}

/** Every account owns the free Battle Pass. This never touches claims or items. */
export async function ensureBattlePassAccess(accountId: string): Promise<void> {
  await query(
    `UPDATE game_documents
        SET data = jsonb_set(
              data,
              '{athena,stats,attributes}',
              COALESCE(data #> '{athena,stats,attributes}', '{}'::jsonb)
                || jsonb_build_object(
                     'book_purchased', true,
                     'season_num', $2::int,
                     'book_level', GREATEST(COALESCE((data #>> '{athena,stats,attributes,book_level}')::int, 1), 1)
                   ),
              true
            ),
            updated_at = now()
      WHERE collection = 'Accounts' AND id = $1
        AND COALESCE((data #>> '{athena,stats,attributes,book_purchased}')::boolean, false) = false`,
    [accountId, BATTLE_PASS_SEASON]
  );
}

async function resolvedRewards(): Promise<RewardView[]> {
  const raw = (rewardsFile as { season: number; rewards: RawReward[] }).rewards;
  let catalog: Awaited<ReturnType<typeof cosmeticsCatalog>> = [];
  try {
    catalog = await cosmeticsCatalog();
  } catch {
    catalog = [];
  }
  const byTemplate = new Map(catalog.map((item) => [item.templateId.toLowerCase(), item]));
  return raw.map((reward) => {
    const found = byTemplate.get(reward.templateId.toLowerCase());
    return {
      ...reward,
      templateId: found?.templateId || reward.templateId,
      quantity: Math.max(1, Number(reward.quantity) || 1),
      name: found?.name || humanize(reward.templateId, reward.quantity),
      icon: found?.icon || null,
      claimed: false,
      claimable: false,
    };
  });
}

export async function battlePassState(userId: string, accountId: string) {
  await ensureBattlePassAccess(accountId);
  const [progress, claims, account, rewards] = await Promise.all([
    one<{ total_xp: number; level: number }>(
      `SELECT total_xp, level FROM battle_pass_progress WHERE user_id = $1`,
      [userId]
    ),
    query<{ reward_key: string }>(
      `SELECT reward_key FROM battle_pass_claims WHERE user_id = $1 AND season = $2`,
      [userId, BATTLE_PASS_SEASON]
    ),
    one<{ data: any }>(`SELECT data FROM game_documents WHERE collection = 'Accounts' AND id = $1`, [accountId]),
    resolvedRewards(),
  ]);

  const bookLevel = Number(account?.data?.athena?.stats?.attributes?.book_level || 1);
  const level = Math.max(Number(progress?.level || 1), Number.isFinite(bookLevel) ? bookLevel : 1);
  const totalXp = Number(progress?.total_xp || 0);
  const claimed = new Set(claims.rows.map((row) => row.reward_key));
  const views = rewards.map((reward) => ({
    ...reward,
    claimed: claimed.has(reward.key),
    claimable: !claimed.has(reward.key) && reward.tier <= level,
  }));

  return {
    season: BATTLE_PASS_SEASON,
    seasonName: "Chapter 2 Season 2",
    free: true,
    bookPurchased: Boolean(account?.data?.athena?.stats?.attributes?.book_purchased ?? true),
    level,
    totalXp,
    xpPerTier: BATTLE_PASS_XP_PER_TIER,
    xpIntoLevel: level >= MAX_LEVEL ? 0 : totalXp % BATTLE_PASS_XP_PER_TIER,
    balance: balanceFrom(account?.data?.common_core),
    claimedCount: claimed.size,
    claimableCount: views.filter((reward) => reward.claimable).length,
    rewards: views,
  };
}

export async function claimBattlePassReward(userId: string, accountId: string, rewardKey: string) {
  const rewards = await resolvedRewards();
  const reward = rewards.find((candidate) => candidate.key === rewardKey);
  if (!reward) throw new ClientError("Unknown Battle Pass reward", 404);

  return withTransaction(async (client) => {
    const progress = await client.query<{ level: number; total_xp: number }>(
      `SELECT level, total_xp FROM battle_pass_progress WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    const accountRow = await client.query<{ data: any }>(
      `SELECT data FROM game_documents WHERE collection = 'Accounts' AND id = $1 FOR UPDATE`,
      [accountId]
    );
    if (!accountRow.rows[0]) throw new ClientError("Game account not found", 404);
    const account = accountRow.rows[0].data;
    const bookLevel = Number(account?.athena?.stats?.attributes?.book_level || 1);
    const level = Math.max(Number(progress.rows[0]?.level || 1), Number.isFinite(bookLevel) ? bookLevel : 1);
    if (reward.tier > level) {
      throw new ClientError(
        `Tier ${reward.tier} is locked. Reach Battle Pass level ${reward.tier} first.`,
        403
      );
    }

    const inserted = await client.query(
      `INSERT INTO battle_pass_claims
         (user_id, season, reward_key, tier, track, item_template, item_name, quantity)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (user_id, season, reward_key) DO NOTHING
       RETURNING *`,
      [
        userId,
        BATTLE_PASS_SEASON,
        reward.key,
        reward.tier,
        reward.track,
        reward.templateId,
        reward.name,
        reward.quantity,
      ]
    );

    if (!inserted.rows[0]) {
      return {
        duplicate: true,
        reward: { id: reward.key, tier: reward.tier, name: reward.name, templateId: reward.templateId },
        balance: balanceFrom(account.common_core),
      };
    }

    let granted = false;
    let balance = balanceFrom(account.common_core);
    if (/^Currency:/i.test(reward.templateId)) {
      balance += reward.quantity;
      setBalance(account.common_core, balance);
      granted = true;
    } else {
      const target =
        /^(BannerToken|Token|ChallengeBundleSchedule):/i.test(reward.templateId)
          ? account.common_core
          : account.athena;
      if (!target) throw new ClientError("This account has no matching profile", 409);
      target.items = target.items && typeof target.items === "object" ? target.items : {};
      const owned = Object.values<any>(target.items).some(
        (item) => String(item?.templateId || "").toLowerCase() === reward.templateId.toLowerCase()
      );
      if (!owned) {
        target.items[randomUUID()] = {
          templateId: reward.templateId,
          attributes: { item_seen: false },
          quantity: reward.quantity,
        };
        granted = true;
      }
      target.rvn = Number(target.rvn || 0) + 1;
      target.commandRevision = Number(target.commandRevision || 0) + 1;
      target.Updated = new Date().toISOString();
    }

    applyBattlePassProfile(
      account,
      Math.max(Number(progress.rows[0]?.total_xp || 0), (level - 1) * BATTLE_PASS_XP_PER_TIER)
    );
    account.profilerevision = Number(account.profilerevision || 1) + 1;
    account.RVN = Number(account.RVN || 1) + 1;
    await client.query(
      `UPDATE game_documents SET data = $2::jsonb, updated_at = now()
        WHERE collection = 'Accounts' AND id = $1`,
      [accountId, JSON.stringify(account)]
    );

    return {
      duplicate: false,
      granted,
      balance,
      reward: {
        id: reward.key,
        tier: reward.tier,
        track: reward.track,
        name: reward.name,
        templateId: reward.templateId,
        quantity: reward.quantity,
      },
    };
  });
}

export async function rewardProfile(userId: string, accountId: string) {
  const [account, streak, matches, transactions] = await Promise.all([
    one<{ data: any }>(`SELECT data FROM game_documents WHERE collection = 'Accounts' AND id = $1`, [accountId]),
    one<{ current_streak: number }>(`SELECT current_streak FROM reward_streaks WHERE user_id = $1`, [userId]),
    query(
      `SELECT match_key, playlist, placement, eliminations, victory, streak_after,
              vbucks_earned, balance_after, battle_pass_xp, battle_pass_level, created_at
         FROM reward_matches WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [userId]
    ),
    query(
      `SELECT kind, amount, balance_after, description, created_at
         FROM reward_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [userId]
    ),
  ]);

  return {
    balance: balanceFrom(account?.data?.common_core),
    winStreak: Number(streak?.current_streak ?? 0),
    matches: matches.rows,
    transactions: transactions.rows,
    rules: {
      elimination: 10,
      victory: 50,
      winStreak: 300,
      note: "A two-win streak pays 300 V-Bucks for the second win instead of 50 + 300.",
    },
  };
}
