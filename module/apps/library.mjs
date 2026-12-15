import { getCatalog } from "../gear/catalog.mjs";
import { LIBRARY_KINDS, itemDocsFor, multiModeIds } from "../gear/profiles.mjs";
import { tagList } from "../gear/display.mjs";
import { classOfName, sameAmmo, weaponAmmoClass } from "../ammo.mjs";
import { groupOf, money as moneyText } from "../ledger.mjs";
import { getPrefs, setPrefs } from "../library-prefs.mjs";
import { purchase } from "../shop.mjs";
import { weaponSkillKeys } from "../gear/weapon.mjs";
import { option, isSpecialAmmo, SPECIAL_AMMO_FACTOR } from "../options.mjs";

/** A catalog cell with several profiles separates them with a line of dashes: returns the separate pieces. */
export const splitProfiles = (text, { lines = false } = {}) => String(text ?? "").split(lines ? /\s*\n(?:\s*-{3,}\s*\n)?\s*/ : /\s*\n\s*-{3,}\s*\n\s*/).map(t => t.trim());

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const money = n => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Browse the gear catalog and add items to a character. */
/** Columns sized to their longest entry instead of sharing the spare width. */
/** Columns that are not shown in the library. */
const HIDDEN_COLS = /^condition$/i;
const SHRINK = /^(name|vehicle name|standard ammo|ammo class|ammo type)$/i;

export class GearLibrary extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "ranger-library-window"],
    position: { width: 1040, height: 720 },
    window: { resizable: true },
    actions: { addItem: GearLibrary.#onAdd }
  };

  static PARTS = { main: { template: "systems/ranger/templates/library.hbs" } };

  /** `shop: true` makes it a shop: items are bought (price asked, charged to the ledger) instead of added for free. */
  constructor(actor, kind, { shop = false, ...options } = {}) {
    super({ id: `ranger-${shop ? "shop" : "library"}-${actor.id}-${kind}`, window: { title: `${shop ? "Shop" : "Gear library"}: ${LIBRARY_KINDS[kind].title}` }, ...options });
    this.shop = shop;
    this.actor = actor;
    this.kind = kind;
    this.tableKey = LIBRARY_KINDS[kind].tables[0];
    const prefs = getPrefs(game.user, actor.id);
    this.recommended = prefs.recommended; // weapons: only those the character has a skill in
    this.prioritize = prefs.prioritize; // ammo for weapons the character owns goes first
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const catalog = await getCatalog();
    const tables = LIBRARY_KINDS[this.kind].tables.map(k => catalog.table(k)).filter(Boolean);
    const table = tables.find(t => t.key === this.tableKey) ?? tables[0];
    if (!table) return Object.assign(context, { empty: true });

    const typeCol = table.columns.find(c => c.toLowerCase() === "type");
    const sectionsOf = item => {
      if (typeCol) {
        const parts = String(item.fields[typeCol] ?? "").replace(/\([^)]*\)/g, "").split(/\n|\/|,|\s+or\s+/i)
          .map(s => s.trim()).filter(Boolean).map(cap);
        if (parts.length) return [...new Set(parts)];
      }
      return item.section ? [item.section] : [];
    };
    // Condition is not shown, and in a shop the cost sits under the Buy button instead of in its own column
    const columns = table.columns.filter(c => !HIDDEN_COLS.test(c) && !(this.shop && /^(cost|value)\b/i.test(c)));
    const both = multiModeIds(table.items);
    const isAmmo = table.key === "ammo";
    const simpleAmmo = this.shop && option("simpleAmmo", this.actor); // Simple Ammo: special ammo is a one-time lump sum, standard ammo is free
    const isWeapons = LIBRARY_KINDS[this.kind].tables.length && ["weapons", "unique"].includes(table.key);
    const skills = this.actor.system?.derived?.weaponSkills ?? {};
    const ownedClasses = new Set(this.actor.items.filter(i => i.type === "weapon").map(i => weaponAmmoClass(i.system.stats)).filter(Boolean));
    const sections = new Set();
    const rows = table.items.map(item => {
      const secs = sectionsOf(item);
      secs.forEach(s => sections.add(s));
      return {
        id: item.id,
        owned: isAmmo && ownedClasses.has(classOfName(item.name)),
        text: Object.values(item.fields).join(" ").toLowerCase(),
        sections: secs.join("|"),
        rarity: item.rarity ?? "",
        ...(simpleAmmo && isAmmo
          ? (isSpecialAmmo(item.fields) ? { cost: (Number(item.cost) || 0) * SPECIAL_AMMO_FACTOR, costText: `${moneyText((Number(item.cost) || 0) * SPECIAL_AMMO_FACTOR)} once` } : { cost: 0, costText: "Free" })
          : { cost: Number(item.cost ?? 0) || 0, costText: this.shop && item.cost != null ? moneyText(Number(item.cost) || 0) : "" }),
        recSkills: isWeapons ? weaponSkillKeys(item.fields).filter(k => (skills[k] ?? 0) >= 1).join("|") : "",
        addLabel: this.shop ? (both.has(item.id) ? "Buy both" : "Buy") : both.has(item.id) ? "Add both" : "Add",
        cells: columns.map(col => {
          const v = item.fields[col];
          const isTags = /tags/i.test(col);
          const text = typeof v === "number" && /cost|value/i.test(col) ? money(v) : (v ?? "");
          // multi-profile weapons ("1d8 / ---- / 1d6 + 5"): each profile is its own line with a thin rule between, not a run of dashes that widens the column
          const parts = splitProfiles(text, { lines: !/^desc/i.test(col) }).map(t => ({ text: t, isTags, tags: isTags ? tagList({ [col]: t }, catalog) : [] }));
          return { isTags, costCell: /^(cost|value)\b/i.test(col), parts, multi: parts.length > 1, wrap: Math.max(...parts.map(p => String(p.text).length)) > 40, shrink: SHRINK.test(col) };
        })
      };
    });
    // Stable sort: owned-weapon ammo first, everything else keeps catalog order
    if (isAmmo && this.prioritize) rows.sort((a, b) => Number(b.owned) - Number(a.owned));
    const maxRarity = getPrefs(game.user, this.actor.id).rarity;
    const rarities = [...new Set(table.items.map(i => i.rarity).filter(r => Number.isInteger(r)))].sort((a, b) => a - b);
    return Object.assign(context, {
      tables: tables.map(t => ({ key: t.key, label: t.label, active: t.key === table.key })),
      multipleTables: tables.length > 1,
      columns: columns.map(c => ({ name: c, shrink: SHRINK.test(c) })), rows,
      sections: [...sections].sort((a, b) => a.localeCompare(b)),
      showSections: sections.size > 1,
      rarities: rarities.map(r => ({ value: r, selected: r === maxRarity })),
      anyRarity: maxRarity < 0,
      total: rows.length,
      shop: this.shop, cash: moneyText(this.actor.system?.cash ?? 0),
      simpleAmmoShop: simpleAmmo && isAmmo, isAmmo, isWeapons, recommended: this.recommended, prioritize: this.prioritize, ownedCount: rows.filter(r => r.owned).length
    });
  }

  /** Search and filters work on the rendered rows, so typing never loses focus. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const root = this.element;
    const search = root.querySelector("[data-filter=search]");
    if (!search) return;
    if (this.initialSearch) { search.value = this.initialSearch; this.initialSearch = ""; } // opened from a "No ammo" alert: that ammo is already searched for
    const section = root.querySelector("[data-filter=section]");
    const rarity = root.querySelector("[data-filter=rarity]");
    const count = root.querySelector("[data-role=count]");
    const rows = [...root.querySelectorAll("tbody tr[data-text]")];
    const apply = () => {
      const q = search.value.trim().toLowerCase();
      const sec = section?.value ?? "";
      const max = rarity.value === "" ? null : Number(rarity.value);
      const rec = root.querySelector("[data-role=recommended]")?.checked ?? false;
      let shown = 0;
      for (const tr of rows) {
        const r = tr.dataset.rarity === "" ? null : Number(tr.dataset.rarity);
        const ok = (!q || tr.dataset.text.includes(q))
          && (!sec || tr.dataset.section.split("|").includes(sec))
          && (max === null || (r !== null && r <= max))
          && (!rec || !!tr.dataset.rec);
        tr.hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = `${shown} of ${rows.length}`;
    };
    this.markAffordable();
    apply();
    search.addEventListener("input", apply);
    section?.addEventListener("change", apply);
    rarity.addEventListener("change", () => {
      setPrefs(game.user, this.actor.id, { rarity: rarity.value === "" ? -1 : Number(rarity.value) });
      apply();
    });
    root.querySelector("[data-role=recommended]")?.addEventListener("change", ev => { this.recommended = ev.currentTarget.checked; setPrefs(game.user, this.actor.id, { recommended: this.recommended }); apply(); });
    root.querySelector("[data-role=prioritize]")?.addEventListener("change", ev => {
      this.prioritize = ev.currentTarget.checked;
      setPrefs(game.user, this.actor.id, { prioritize: this.prioritize });
      this.render();
    });
    root.querySelector("[data-role=table]")?.addEventListener("change", ev => {
      this.tableKey = ev.currentTarget.value;
      this.render();
    });
    apply();
  }

  static async #onAdd(event, target) {
    const catalog = await getCatalog();
    const id = target.dataset.id;
    const table = catalog.table(id.split(":")[0]);
    const item = catalog.findItem(id);
    if (!table || !item) return;
    const docs = itemDocsFor(table, item);
    if (this.shop) return this.#buy(item, docs, table.key, event.shiftKey);
    if (table.key === "ammo") return this.#addAmmo(item, docs[0]);
    await this.actor.createEmbeddedDocuments("Item", docs);
    ui.notifications.info(`Added ${docs.length > 1 ? `${item.name} (${docs.length} profiles)` : item.name} to ${this.actor.name}.`);
  }

  /** In a shop, rows costing more than the character has get the "poor" class (Buy button and cost turn red). */
  markAffordable() {
    if (!this.shop || !this.element) return;
    const cash = Number(this.actor.system?.cash ?? 0);
    for (const tr of this.element.querySelectorAll("tbody tr[data-cost]")) tr.classList.toggle("poor", Number(tr.dataset.cost) > cash + 1e-9);
  }

  /** Buy from the shop: ask the price (shift-click skips that), charge the ledger, add the item. */
  async #buy(item, docs, tableKey, shift) {
    const first = docs[0], isAmmo = tableKey === "ammo";
    if (isAmmo && option("simpleAmmo", this.actor)) return this.#buySimpleAmmo(item, first, shift);
    const unit = Number(first.system.cost ?? item.cost ?? 0) || 0;
    const countable = isAmmo ? { label: "Rounds", initial: 20, min: 1 }
      : ["gear", "mt"].includes(first.type) || (first.type === "weapon" && /grenade/i.test(item.name)) ? { label: "Quantity", initial: 1, min: 1 } : null;
    const ok = await purchase(this.actor, {
      name: item.name, group: groupOf(first.type), unit, qty: countable, shift,
      build: async ({ qty, paid }) => {
        if (isAmmo) {
          const existing = this.actor.items.find(i => i.type === "ammo" && i.system.ref === item.id);
          if (existing) {
            const before = existing.system.paid?.amount ?? 0;
            return existing.update({ "system.current": (existing.system.current ?? 0) + qty, "system.paid": { amount: Math.round((before + paid.amount) * 100) / 100, t: paid.t } });
          }
          return this.actor.createEmbeddedDocuments("Item", [{ ...first, system: { ...first.system, current: qty, paid } }]);
        }
        const made = docs.map((d, i) => ({ ...d, system: { ...d.system, ...(countable ? { qty } : {}), ...(i === 0 ? { paid } : {}) } }));
        return this.actor.createEmbeddedDocuments("Item", made);
      }
    });
    if (ok) { this.element?.querySelector("[data-role=cash]")?.replaceChildren(moneyText(this.actor.system.cash)); this.markAffordable(); }
  }

  /** Simple Ammo: special ammo is bought once (cost × 50) and kept; standard ammo needs no buying. */
  async #buySimpleAmmo(item, first, shift) {
    if (!isSpecialAmmo(item.fields)) return ui.notifications.info(`${item.name} is standard ammo: with Simple Ammo you always have enough.`);
    if (this.actor.items.some(i => i.type === "ammo" && i.system.unlimited && sameAmmo(i.name, item.name))) return ui.notifications.info(`${this.actor.name} already has ${item.name} for good.`);
    const unit = (Number(first.system.cost ?? item.cost ?? 0) || 0) * SPECIAL_AMMO_FACTOR;
    const ok = await purchase(this.actor, {
      name: `${item.name} (kept forever)`, group: groupOf(first.type), unit, qty: null, shift,
      build: async ({ paid }) => this.actor.createEmbeddedDocuments("Item", [{ ...first, system: { ...first.system, current: 0, unlimited: true, paid } }])
    });
    if (ok) this.element?.querySelector("[data-role=cash]")?.replaceChildren(moneyText(this.actor.system.cash));
    if (ok) this.markAffordable();
  }

  /** Ammo comes as a stack, so ask how many rounds to start with. Adding more of a stack you already have tops it up. */
  async #addAmmo(item, doc) {
    const amount = await foundry.applications.api.DialogV2.wait({
      window: { title: `Add ammo: ${item.name}` },
      classes: ["ranger-roll"],
      position: { width: 380 },
      content: `<label class="grow">Rounds to add<input type="number" name="rounds" value="20" min="0" step="1" autofocus></label>`,
      rejectClose: false,
      buttons: [
        { action: "add", label: "Add", icon: "fa-solid fa-plus", default: true,
          callback: (ev, button) => Math.max(0, Math.trunc(Number(button.form.elements.rounds.value)) || 0) },
        { action: "cancel", label: "Cancel", callback: () => null }
      ]
    });
    if (amount === null || amount === undefined) return;
    const existing = this.actor.items.find(i => i.type === "ammo" && i.system.ref === item.id);
    if (existing) {
      await existing.update({ "system.current": (existing.system.current ?? 0) + amount });
      return ui.notifications.info(`Added ${amount} rounds to your ${item.name} stack (now ${(existing.system.current ?? 0)}).`);
    }
    await this.actor.createEmbeddedDocuments("Item", [{ ...doc, system: { ...doc.system, current: amount } }]);
    ui.notifications.info(`Added ${amount} rounds of ${item.name} to ${this.actor.name}.`);
  }
}
