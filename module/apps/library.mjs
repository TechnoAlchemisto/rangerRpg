import { getCatalog } from "../gear/catalog.mjs";
import { LIBRARY_KINDS, itemDocsFor, multiModeIds } from "../gear/profiles.mjs";
import { tagList } from "../gear/display.mjs";
import { classOfName, weaponAmmoClass } from "../ammo.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const money = n => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Browse the gear catalog and add items to a character. */
/** Columns sized to their longest entry instead of sharing the spare width. */
const SHRINK = /^(name|vehicle name|standard ammo|ammo class|ammo type)$/i;

export class GearLibrary extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "ranger-library-window"],
    position: { width: 1040, height: 720 },
    window: { resizable: true },
    actions: { addItem: GearLibrary.#onAdd }
  };

  static PARTS = { main: { template: "systems/ranger/templates/library.hbs" } };

  constructor(actor, kind, options = {}) {
    super({ id: `ranger-library-${actor.id}-${kind}`, window: { title: `Gear library: ${LIBRARY_KINDS[kind].title}` }, ...options });
    this.actor = actor;
    this.kind = kind;
    this.tableKey = LIBRARY_KINDS[kind].tables[0];
    this.prioritize = true; // ammo for weapons the character owns goes first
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
    const both = multiModeIds(table.items);
    const isAmmo = table.key === "ammo";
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
        addLabel: both.has(item.id) ? "Add both" : "Add",
        cells: table.columns.map(col => {
          const v = item.fields[col];
          const isTags = /tags/i.test(col);
          const text = typeof v === "number" && /cost|value/i.test(col) ? money(v) : (v ?? "");
          return { isTags, tags: isTags ? tagList({ [col]: v }, catalog) : [], text, wrap: String(text).length > 40, shrink: SHRINK.test(col) };
        })
      };
    });
    // Stable sort: owned-weapon ammo first, everything else keeps catalog order
    if (isAmmo && this.prioritize) rows.sort((a, b) => Number(b.owned) - Number(a.owned));
    const maxRarity = game.settings.get("ranger", "maxRarity");
    const rarities = [...new Set(table.items.map(i => i.rarity).filter(r => Number.isInteger(r)))].sort((a, b) => a - b);
    return Object.assign(context, {
      tables: tables.map(t => ({ key: t.key, label: t.label, active: t.key === table.key })),
      multipleTables: tables.length > 1,
      columns: table.columns.map(c => ({ name: c, shrink: SHRINK.test(c) })), rows,
      sections: [...sections].sort((a, b) => a.localeCompare(b)),
      showSections: sections.size > 1,
      rarities: rarities.map(r => ({ value: r, selected: r === maxRarity })),
      anyRarity: maxRarity < 0,
      total: rows.length,
      isAmmo, prioritize: this.prioritize, ownedCount: rows.filter(r => r.owned).length
    });
  }

  /** Search and filters work on the rendered rows, so typing never loses focus. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const root = this.element;
    const search = root.querySelector("[data-filter=search]");
    if (!search) return;
    const section = root.querySelector("[data-filter=section]");
    const rarity = root.querySelector("[data-filter=rarity]");
    const count = root.querySelector("[data-role=count]");
    const rows = [...root.querySelectorAll("tbody tr[data-text]")];
    const apply = () => {
      const q = search.value.trim().toLowerCase();
      const sec = section?.value ?? "";
      const max = rarity.value === "" ? null : Number(rarity.value);
      let shown = 0;
      for (const tr of rows) {
        const r = tr.dataset.rarity === "" ? null : Number(tr.dataset.rarity);
        const ok = (!q || tr.dataset.text.includes(q))
          && (!sec || tr.dataset.section.split("|").includes(sec))
          && (max === null || (r !== null && r <= max));
        tr.hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = `${shown} of ${rows.length}`;
    };
    search.addEventListener("input", apply);
    section?.addEventListener("change", apply);
    rarity.addEventListener("change", () => {
      game.settings.set("ranger", "maxRarity", rarity.value === "" ? -1 : Number(rarity.value));
      apply();
    });
    root.querySelector("[data-role=prioritize]")?.addEventListener("change", ev => {
      this.prioritize = ev.currentTarget.checked;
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
    if (table.key === "ammo") return this.#addAmmo(item, docs[0]);
    await this.actor.createEmbeddedDocuments("Item", docs);
    ui.notifications.info(`Added ${docs.length > 1 ? `${item.name} (${docs.length} profiles)` : item.name} to ${this.actor.name}.`);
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
