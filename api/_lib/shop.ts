import { query, withTransaction } from "./db.js";
import { ValidationError } from "./validate.js";

export type ShopSection = "daily" | "weekly";
export type ShopStatus = "draft" | "published" | "archived";

export interface ShopItemRow {
  id: string;
  rotation_id: string;
  template_id: string;
  name: string;
  item_type: string;
  rarity: string;
  section: ShopSection;
  price: number;
  sort_order: number;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ShopRotationRow {
  id: string;
  title: string;
  status: ShopStatus;
  revision: number;
  notes: string;
  created_by: string | null;
  published_by: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShopRotationView extends ShopRotationRow {
  items: ShopItemRow[];
}

const TEMPLATE = /^(Athena[A-Za-z]+):([A-Za-z0-9_.-]{1,96})$/;
const RARITIES = new Set(["common", "uncommon", "rare", "epic", "legendary", "mythic"]);
const TYPE_LABELS: Record<string, string> = {
  AthenaCharacter: "outfit",
  AthenaBackpack: "backbling",
  AthenaPickaxe: "pickaxe",
  AthenaGlider: "glider",
  AthenaDance: "emote",
  AthenaItemWrap: "wrap",
  AthenaLoadingScreen: "loading screen",
  AthenaMusicPack: "music",
  AthenaSkyDiveContrail: "contrail",
  AthenaContrail: "contrail",
  AthenaSpray: "spray",
  AthenaEmoji: "emoji",
  AthenaToy: "toy",
  AthenaPet: "pet",
  AthenaCharm: "charm",
  AthenaBanner: "banner",
};

function templateType(templateId: string): string {
  const match = templateId.match(TEMPLATE);
  return match ? TYPE_LABELS[match[1]] || "cosmetic" : "cosmetic";
}

function displayAsset(templateId: string): string {
  const asset = templateId.split(":").slice(1).join(":");
  return `/Game/Catalog/DisplayAssets/DA_Featured_${asset}.DA_Featured_${asset}`;
}

function iconValue(value: unknown, fallback?: unknown): string | null {
  const raw = typeof value === "string" && value.trim() ? value.trim() : typeof fallback === "string" ? fallback : "";
  if (!raw) return null;
  if (raw.length > 500) throw new ValidationError("Image URL is too long");
  if (!/^https:\/\//i.test(raw) && !raw.startsWith("/assets/")) {
    throw new ValidationError("Image must be an https URL or a local /assets/ path");
  }
  return raw;
}

function cleanText(value: unknown, field: string, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new ValidationError(`${field} is required`);
  if (text.length > max) throw new ValidationError(`${field} is too long`);
  return text;
}

function priceValue(value: unknown): number {
  const price = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(price) || price < 0 || price > 1_000_000) {
    throw new ValidationError("Price must be a whole number between 0 and 1,000,000 V-Bucks");
  }
  return price;
}

export interface ValidShopItemInput {
  templateId: string;
  name: string;
  itemType: string;
  rarity: string;
  section: ShopSection;
  price: number;
  metadata: Record<string, unknown>;
}

export function validateShopItem(input: any, fallback?: ShopItemRow): ValidShopItemInput {
  const templateId = String(input?.templateId ?? fallback?.template_id ?? "").trim();
  if (!TEMPLATE.test(templateId)) {
    throw new ValidationError(
      "Template ID must be a supported Athena cosmetic, for example AthenaCharacter:CID_... "
    );
  }
  const name = cleanText(input?.name ?? fallback?.name, "Name", 80);
  const section = String(input?.section ?? fallback?.section ?? "").toLowerCase();
  if (section !== "daily" && section !== "weekly") {
    throw new ValidationError("Section must be daily or weekly");
  }
  const rarity = String(input?.rarity ?? fallback?.rarity ?? "common").toLowerCase();
  if (!RARITIES.has(rarity)) throw new ValidationError("Unknown cosmetic rarity");
  return {
    templateId,
    name,
    itemType: templateType(templateId),
    rarity,
    section,
    price: priceValue(input?.price ?? fallback?.price),
    metadata: {
      ...(fallback?.metadata || {}),
      displayAssetPath: displayAsset(templateId),
      icon: iconValue(input?.image ?? input?.icon, fallback?.metadata?.icon),
      metaInfo: [
        { key: "SectionId", value: section === "weekly" ? "Featured" : "Daily" },
        { key: "TileSize", value: "Small" },
      ],
    },
  };
}

export function attachShopIcons(
  rotation: ShopRotationView | null,
  catalog: Array<{ templateId: string; icon: string | null }>
): ShopRotationView | null {
  if (!rotation) return null;
  const icons = new Map(catalog.map((item) => [item.templateId.toLowerCase(), item.icon]));
  return {
    ...rotation,
    items: rotation.items.map((item) => ({
      ...item,
      metadata: {
        ...item.metadata,
        icon: item.metadata?.icon || icons.get(item.template_id.toLowerCase()) || null,
      },
    })),
  };
}

export async function loadRotation(id: string): Promise<ShopRotationView | null> {
  const rotation = await query<ShopRotationRow>(`SELECT * FROM shop_rotations WHERE id = $1`, [id]);
  if (!rotation.rows[0]) return null;
  const items = await query<ShopItemRow>(
    `SELECT * FROM shop_items WHERE rotation_id = $1
      ORDER BY section, sort_order, name`,
    [id]
  );
  return { ...rotation.rows[0], items: items.rows };
}

export async function getPublishedRotation(): Promise<ShopRotationView | null> {
  const result = await query<{ id: string }>(
    `SELECT id FROM shop_rotations WHERE status = 'published' ORDER BY published_at DESC NULLS LAST LIMIT 1`
  );
  return result.rows[0] ? loadRotation(result.rows[0].id) : null;
}

export async function getDraftRotation(): Promise<ShopRotationView | null> {
  const result = await query<{ id: string }>(
    `SELECT id FROM shop_rotations WHERE status = 'draft' ORDER BY created_at DESC LIMIT 1`
  );
  return result.rows[0] ? loadRotation(result.rows[0].id) : null;
}

/**
 * Editing always happens on a draft, copied from the live rotation. A draft
 * is explicit so an accidental price change is not live until Publish.
 */
export async function ensureDraft(actorId: string): Promise<ShopRotationView> {
  const existing = await getDraftRotation();
  if (existing) return existing;

  const published = await getPublishedRotation();
  if (!published) throw new ValidationError("No published shop rotation exists to copy");

  return withTransaction(async (client) => {
    const inserted = await client.query<ShopRotationRow>(
      `INSERT INTO shop_rotations (title, status, revision, notes, created_by)
       VALUES ($1, 'draft', $2, $3, $4)
       RETURNING *`,
      [published.title, published.revision + 1, published.notes, actorId]
    );
    const draft = inserted.rows[0];
    for (const item of published.items) {
      await client.query(
        `INSERT INTO shop_items
           (rotation_id, template_id, name, item_type, rarity, section, price, sort_order, metadata)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
        [
          draft.id,
          item.template_id,
          item.name,
          item.item_type,
          item.rarity,
          item.section,
          item.price,
          item.sort_order,
          JSON.stringify(item.metadata || {}),
        ]
      );
    }
    await client.query(
      `INSERT INTO shop_rotation_events (rotation_id, actor_id, action, details)
       VALUES ($1,$2,'draft.created',$3::jsonb)`,
      [draft.id, actorId, JSON.stringify({ copiedFrom: published.id, revision: draft.revision })]
    );
    const items = await client.query<ShopItemRow>(
      `SELECT * FROM shop_items WHERE rotation_id = $1 ORDER BY section, sort_order, name`,
      [draft.id]
    );
    return { ...draft, items: items.rows };
  });
}

export async function discardDraft(actorId: string): Promise<boolean> {
  const draft = await getDraftRotation();
  if (!draft) return false;
  await withTransaction(async (client) => {
    await client.query(`DELETE FROM shop_rotations WHERE id = $1 AND status = 'draft'`, [draft.id]);
    await client.query(
      `INSERT INTO shop_rotation_events (rotation_id, actor_id, action, details)
       VALUES (NULL,$1,'draft.discarded',$2::jsonb)`,
      [actorId, JSON.stringify({ rotationId: draft.id, revision: draft.revision })]
    );
  });
  return true;
}

interface WebhookResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  messageId?: string;
}

function webhookLines(items: ShopItemRow[]): string {
  return items
    .slice(0, 12)
    .map(
      (item) =>
        `**${item.name}** — ${Number(item.price).toLocaleString("en-GB")} V-Bucks\n\`${item.template_id}\``
    )
    .join("\n");
}

/** Sends the real rotation card. Failures never roll back the rotation. */
export async function sendRotationWebhook(rotation: ShopRotationView): Promise<WebhookResult> {
  const raw = process.env.SHOP_WEBHOOK_URL;
  if (!raw) return { ok: false, skipped: true, error: "SHOP_WEBHOOK_URL is not configured" };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "SHOP_WEBHOOK_URL is invalid" };
  }
  if (
    parsed.protocol !== "https:" ||
    !["discord.com", "discordapp.com", "www.discord.com", "www.discordapp.com"].includes(parsed.hostname) ||
    !parsed.pathname.startsWith("/api/webhooks/")
  ) {
    return { ok: false, error: "SHOP_WEBHOOK_URL must be a Discord webhook URL" };
  }

  const daily = rotation.items.filter((item) => item.section === "daily");
  const weekly = rotation.items.filter((item) => item.section === "weekly");
  const fields = [
    daily.length ? { name: `Daily · ${daily.length} items`, value: webhookLines(daily).slice(0, 1020) } : null,
    weekly.length ? { name: `Featured · ${weekly.length} items`, value: webhookLines(weekly).slice(0, 1020) } : null,
  ].filter(Boolean);

  parsed.searchParams.set("wait", "true");
  try {
    const response = await fetch(parsed.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "NexiumFN Shop",
        embeds: [
          {
            title: `NexiumFN Item Shop · ${rotation.title}`,
            description: `Rotation **r${rotation.revision}** is now live in game.`,
            color: 0x8b5cf6,
            fields,
            footer: { text: "NexiumFN · Item Shop rotation" },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error("[shop-webhook] Discord rejected the rotation", response.status);
      return { ok: false, error: `Discord returned ${response.status}` };
    }
    const message = (await response.json().catch(() => null)) as { id?: string } | null;
    return { ok: true, messageId: message?.id };
  } catch (error) {
    console.error("[shop-webhook] rotation delivery failed", (error as Error).message);
    return { ok: false, error: "Discord webhook request failed" };
  }
}
