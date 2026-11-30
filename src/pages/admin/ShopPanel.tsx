import { useCallback, useEffect, useState, type FormEvent } from "react";
import { adminApi } from "../../lib/api";
import { formatDate, formatRelative } from "../../lib/format";
import type { AdminShopItem, AdminShopPayload, AdminShopRotation, CosmeticItem } from "../../lib/types";

type Notify = (message: string, tone?: "success" | "error") => void;

const RARITIES = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];

function itemName(item: AdminShopItem) {
  return item.name || item.template_id.split(":").slice(1).join(":");
}

function ShopThumb({ item, size = "sm" }: { item: AdminShopItem; size?: "sm" | "lg" }) {
  const icon = item.metadata?.icon;
  return (
    <span className={`shop-thumb shop-thumb-${size}`}>
      {icon ? <img src={icon} alt="" loading="lazy" /> : <span>{itemName(item).slice(0, 2)}</span>}
    </span>
  );
}

function itemsFor(rotation: AdminShopRotation | null, section: "daily" | "weekly") {
  return (rotation?.items ?? []).filter((item) => item.section === section);
}

function PreviewGroup({ title, items }: { title: string; items: AdminShopItem[] }) {
  return (
    <div className="shop-preview-group">
      <h4>{title}</h4>
      <div className="shop-preview-grid">
        {items.map((item) => (
          <div className="shop-preview-card" key={item.id}>
            <ShopThumb item={item} size="lg" />
            <span className="shop-preview-rarity">{item.rarity}</span>
            <b>{itemName(item)}</b>
            <small>{item.template_id}</small>
            <strong>{Number(item.price).toLocaleString("en-GB")} V-Bucks</strong>
          </div>
        ))}
        {!items.length && <p className="muted">No items in this section.</p>}
      </div>
    </div>
  );
}

export function ShopPanel({ notify }: { notify: Notify }) {
  const [data, setData] = useState<AdminShopPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalog, setCatalog] = useState<CosmeticItem[]>([]);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [form, setForm] = useState({
    templateId: "",
    name: "",
    section: "daily" as "daily" | "weekly",
    price: "800",
    rarity: "rare",
    image: "",
  });
  const [prices, setPrices] = useState<Record<string, string>>({});

  const applyData = (payload: AdminShopPayload) => {
    setData(payload);
    setPrices(
      Object.fromEntries((payload.draft?.items ?? []).map((item) => [item.id, String(item.price)]))
    );
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await adminApi.shop();
      applyData(payload);
      setError(null);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const startDraft = async () => {
    setBusy(true);
    try {
      await adminApi.createShopDraft();
      notify("Draft created from the live rotation. Changes stay off the live shop until published.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const discardDraft = async () => {
    if (!window.confirm("Discard every unpublished shop change?")) return;
    setBusy(true);
    try {
      await adminApi.discardShopDraft();
      notify("Draft discarded. The live rotation was not changed.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const searchCatalog = async () => {
    setCatalogBusy(true);
    try {
      const result = await adminApi.cosmetics({ search: catalogQuery.trim(), limit: 12 });
      setCatalog(result.items);
      if (!result.items.length) notify("No cosmetics matched that search.", "error");
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setCatalogBusy(false);
    }
  };

  const chooseCatalogItem = (item: CosmeticItem) => {
    setForm((value) => ({
      ...value,
      templateId: item.templateId,
      name: item.name,
      rarity: (item.rarity || value.rarity).toLowerCase(),
      image: item.icon || "",
    }));
  };

  const addItem = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await adminApi.addShopItem({
        templateId: form.templateId.trim(),
        name: form.name.trim(),
        section: form.section,
        price: Number(form.price),
        rarity: form.rarity,
        image: form.image || undefined,
      });
      notify("Item added to the draft. Publish the rotation to make it live in game.");
      setForm((value) => ({ ...value, templateId: "", name: "", image: "" }));
      setCatalog([]);
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const saveItem = async (item: AdminShopItem) => {
    setBusy(true);
    try {
      await adminApi.updateShopItem(item.id, {
        price: Number(prices[item.id] ?? item.price),
        name: item.name,
        section: item.section,
        rarity: item.rarity,
      });
      notify("Draft item saved.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (item: AdminShopItem) => {
    if (!window.confirm(`Remove ${itemName(item)} from the draft rotation?`)) return;
    setBusy(true);
    try {
      await adminApi.removeShopItem(item.id);
      notify("Item removed from the draft.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    if (!data?.draft) return;
    if (
      !window.confirm(
        "Publish this rotation? The live in-game shop will use these items and prices immediately, and a Discord webhook will be sent."
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await adminApi.publishShop({ notes: data.draft.notes });
      notify(
        result.webhook.ok
          ? `Rotation r${result.published.revision} published and the Discord webhook was delivered.`
          : `Rotation r${result.published.revision} published. Webhook: ${
              result.webhook.skipped ? "not configured" : result.webhook.error || "delivery failed"
            }.`,
        result.webhook.ok ? "success" : "error"
      );
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <div className="admin-loading-row">Loading shop rotations…</div>;

  return (
    <div className="admin-section">
      {error && (
        <div className="notice notice-error">
          <b>The shop could not be loaded.</b>
          <p>{error}</p>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      <div className="admin-toolbar">
        <div>
          <h3>Item shop</h3>
          <p className="muted">
            The published rotation is what the 12.50 backend serves. Drafts and every change are stored in
            PostgreSQL and audited.
          </p>
        </div>
        <div className="admin-toolbar-actions">
          {data?.draft ? (
            <>
              <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => setPreview((value) => !value)}>
                {preview ? "Hide preview" : "Preview draft"}
              </button>
              <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => void discardDraft()}>
                Discard draft
              </button>
              <button className="btn btn-primary btn-sm" type="button" disabled={busy || !data.draft.items.length} onClick={() => void publish()}>
                Publish rotation
              </button>
            </>
          ) : (
            <button className="btn btn-primary btn-sm" type="button" disabled={busy || !data?.published} onClick={() => void startDraft()}>
              Start draft
            </button>
          )}
        </div>
      </div>

      <div className="admin-panels">
        <div className="admin-panel">
          <span className="admin-muted">Live rotation</span>
          <h3>{data?.published?.title || "No live rotation"}</h3>
          <p className="muted">
            {data?.published
              ? `Revision r${data.published.revision} · ${data.published.items.length} items · published ${formatRelative(data.published.published_at)}`
              : "Publish a rotation before testing the game shop."}
          </p>
        </div>
        <div className="admin-panel">
          <span className="admin-muted">Draft</span>
          <h3>{data?.draft ? `Revision r${data.draft.revision}` : "No draft"}</h3>
          <p className="muted">
            {data?.draft
              ? `${data.draft.items.length} items · ${data.draft.items.filter((item) => item.section === "daily").length} daily · ${data.draft.items.filter((item) => item.section === "weekly").length} featured`
              : "Start a draft to change prices or items without touching the live shop."}
          </p>
        </div>
        <div className="admin-panel">
          <span className="admin-muted">Webhook</span>
          <h3>Discord rotation</h3>
          <p className="muted">Publishing sends item names, template IDs and prices to the configured shop webhook.</p>
        </div>
      </div>

      {data?.draft && preview && (
        <div className="admin-panel shop-preview">
          <div className="card-head-row">
            <div>
              <h3>Draft preview</h3>
              <p className="muted">This is exactly what the next published rotation will contain.</p>
            </div>
            <span className="badge badge-admin">Not live</span>
          </div>
          <PreviewGroup title="Featured" items={itemsFor(data.draft, "weekly")} />
          <PreviewGroup title="Daily" items={itemsFor(data.draft, "daily")} />
        </div>
      )}

      {data?.draft ? (
        <>
          <div className="release-grid">
            <form className="admin-panel release-form" onSubmit={addItem}>
              <h3>Add a cosmetic</h3>
              <p className="muted">Only valid Athena cosmetic template IDs are accepted.</p>
              <div className="admin-toolbar">
                <input
                  className="input"
                  placeholder="Search the cosmetic catalog…"
                  value={catalogQuery}
                  onChange={(event) => setCatalogQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void searchCatalog();
                    }
                  }}
                />
                <button className="btn btn-ghost btn-sm" type="button" disabled={catalogBusy} onClick={() => void searchCatalog()}>
                  {catalogBusy ? "Searching…" : "Search"}
                </button>
              </div>
              {catalog.length > 0 && (
                <div className="shop-catalog-results">
                  {catalog.map((item) => (
                    <button
                      className="shop-catalog-result"
                      type="button"
                      key={item.templateId}
                      onClick={() => chooseCatalogItem(item)}
                    >
                      {item.icon ? <img src={item.icon} alt="" loading="lazy" /> : <span className="shop-catalog-fallback">{item.name.slice(0, 2)}</span>}
                      <b>{item.name}</b>
                      <small>{item.typeLabel} · {item.rarity || "common"}</small>
                      <code>{item.templateId}</code>
                    </button>
                  ))}
                </div>
              )}
              <label className="field">
                <span>Template ID</span>
                <input
                  className="input mono"
                  required
                  placeholder="AthenaCharacter:CID_..."
                  value={form.templateId}
                  onChange={(event) => setForm({ ...form, templateId: event.target.value })}
                  onBlur={() => {
                    const templateId = form.templateId.trim();
                    if (!templateId || form.name.trim()) return;
                    void adminApi
                      .resolveShopCosmetic(templateId)
                      .then((result) => {
                        setForm((value) => ({
                          ...value,
                          templateId: result.item.templateId,
                          name: result.item.name,
                          rarity: (result.item.rarity || value.rarity).toLowerCase(),
                          image: result.item.icon || "",
                        }));
                        notify(`Found ${result.item.name} in the catalogue.`);
                      })
                      .catch((reason: Error) => notify(reason.message, "error"));
                  }}
                />
              </label>
              {form.image && (
                <div className="shop-form-preview">
                  <img src={form.image} alt="" />
                  <span>
                    <b>{form.name || "Selected cosmetic"}</b>
                    <small>This image appears in the shop preview and the admin table.</small>
                  </span>
                </div>
              )}
              <label className="field">
                <span>Display name</span>
                <input
                  className="input"
                  required
                  maxLength={80}
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </label>
              <div className="content-form-row">
                <label className="field">
                  <span>Section</span>
                  <select
                    className="select"
                    value={form.section}
                    onChange={(event) => setForm({ ...form, section: event.target.value as "daily" | "weekly" })}
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Featured</option>
                  </select>
                </label>
                <label className="field">
                  <span>Rarity</span>
                  <select
                    className="select"
                    value={form.rarity}
                    onChange={(event) => setForm({ ...form, rarity: event.target.value })}
                  >
                    {RARITIES.map((rarity) => (
                      <option key={rarity} value={rarity}>{rarity}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Price in V-Bucks</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={1000000}
                  step={1}
                  required
                  value={form.price}
                  onChange={(event) => setForm({ ...form, price: event.target.value })}
                />
              </label>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Saving…" : "Add to draft"}
              </button>
            </form>

            <div className="admin-panel">
              <h3>Draft items</h3>
              <p className="muted">Change a price, then save the row. Publishing applies all saved changes.</p>
              <div className="table-card">
                <div className="data-table admin-table shop-table">
                  <div className="data-row data-head">
                    <span>Item</span>
                    <span>Section</span>
                    <span>Type</span>
                    <span>Price</span>
                    <span>Actions</span>
                  </div>
                  {data.draft.items.map((item) => (
                    <div className="data-row" key={item.id}>
                      <span className="shop-item-cell">
                        <ShopThumb item={item} />
                        <span>
                          <b>{itemName(item)}</b>
                          <small className="mono">{item.template_id}</small>
                        </span>
                      </span>
                      <span>
                        <select
                          className="select select-sm"
                          value={item.section}
                          disabled={busy}
                          onChange={(event) =>
                            void adminApi
                              .updateShopItem(item.id, { section: event.target.value as "daily" | "weekly" })
                              .then(load)
                              .then(() => notify("Item section updated in the draft."))
                              .catch((reason: Error) => notify(reason.message, "error"))
                          }
                        >
                          <option value="daily">Daily</option>
                          <option value="weekly">Featured</option>
                        </select>
                      </span>
                      <span className="admin-muted">{item.item_type}</span>
                      <span>
                        <input
                          className="input shop-price-input"
                          type="number"
                          min={0}
                          max={1000000}
                          step={1}
                          value={prices[item.id] ?? String(item.price)}
                          onChange={(event) => setPrices({ ...prices, [item.id]: event.target.value })}
                          aria-label={`Price for ${itemName(item)}`}
                        />
                      </span>
                      <span className="admin-actions">
                        <button className="btn btn-ghost btn-xs" type="button" disabled={busy} onClick={() => void saveItem(item)}>
                          Save
                        </button>
                        <button className="btn btn-danger btn-xs" type="button" disabled={busy} onClick={() => void removeItem(item)}>
                          Remove
                        </button>
                      </span>
                    </div>
                  ))}
                  {!data.draft.items.length && <div className="admin-loading-row">The draft is empty. Add a cosmetic to begin.</div>}
                </div>
              </div>
            </div>
          </div>

          <div className="admin-panel">
            <h3>Live rotation</h3>
            <p className="muted">Read-only summary of what the game is serving right now.</p>
            <div className="table-card">
              <div className="data-table admin-table shop-table">
                <div className="data-row data-head">
                  <span>Item</span>
                  <span>Section</span>
                  <span>Type</span>
                  <span>Price</span>
                  <span>State</span>
                </div>
                {(data.published?.items ?? []).map((item) => (
                  <div className="data-row" key={item.id}>
                    <span className="shop-item-cell">
                      <ShopThumb item={item} />
                      <span>
                        <b>{item.name}</b>
                        <small className="mono">{item.template_id}</small>
                      </span>
                    </span>
                    <span>{item.section === "weekly" ? "Featured" : "Daily"}</span>
                    <span className="admin-muted">{item.item_type}</span>
                    <span>{Number(item.price).toLocaleString("en-GB")} V-Bucks</span>
                    <span><span className="badge badge-ok">Live</span></span>
                  </div>
                ))}
                {!data.published?.items.length && <div className="admin-loading-row">No live items.</div>}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="admin-panel">
          <h3>No draft open</h3>
          <p className="muted">
            The live rotation stays untouched until you publish a draft. Start one to edit prices or replace items.
          </p>
          <button className="btn btn-primary" type="button" disabled={busy || !data?.published} onClick={() => void startDraft()}>
            Start draft from live rotation
          </button>
        </div>
      )}

      <div className="admin-panel">
        <h3>Rotation history</h3>
        <div className="table-card">
          <div className="data-table admin-table shop-history-table">
            <div className="data-row data-head">
              <span>Action</span>
              <span>Actor</span>
              <span>When</span>
            </div>
            {(data?.events ?? []).map((event) => (
              <div className="data-row" key={String(event.id)}>
                <span>
                  <b>{event.action}</b>
                  <small className="mono">{JSON.stringify(event.details).slice(0, 120)}</small>
                </span>
                <span className="admin-muted">{event.actor || "system"}</span>
                <span className="admin-muted">{formatDate(event.created_at)}</span>
              </div>
            ))}
            {!data?.events.length && <div className="admin-loading-row">No rotations recorded yet.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
