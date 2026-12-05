import { getCatalog } from "../gear/catalog.mjs";
import { profileGroup } from "../gear/profiles.mjs";
import { attachmentRows } from "../gear/display.mjs";
import { weaponInfo } from "../gear/weapon.mjs";
import { purchase } from "../shop.mjs";
import { attachmentCost, attachmentLoad, attachmentRarity, describeEffect, fitList, parseEffect, toNum, weaponFacts } from "../attachments.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const money = n => (n == null ? "?" : "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 }));
const effectText = stats => String(Object.entries(stats ?? {}).find(([k]) => /^effect/i.test(k))?.[1] ?? "");

/** Fit, remove and buy the attachments on one weapon. */
export class AttachmentPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "ranger-library-window"],
    position: { width: 940, height: 680 },
    window: { resizable: true },
    actions: { fit: AttachmentPicker.#onFit, buyFit: AttachmentPicker.#onBuyFit, unfit: AttachmentPicker.#onUnfit }
  };

  static PARTS = { main: { template: "systems/ranger/templates/attachments.hbs" } };

  constructor(actor, item, options = {}) {
    super({ id: `ranger-attach-${item.id}`, window: { title: `Attachments: ${item.name}` }, ...options });
    this.actor = actor;
    this.itemId = item.id;
  }

  get item() { return this.actor.items.get(this.itemId); }

  /** The weapon as a whole: its profiles share attachments, and the first profile carries the load, cost and rarity. */
  #context() {
    const item = this.item;
    const items = [...this.actor.items];
    const group = profileGroup(items, item);
    const first = group[0];
    return {
      item, group, first,
      base: { load: first.system.load, rarity: first.system.rarity ?? toNum(first.system.stats?.Rarity), tableKey: first.system.tableKey }
    };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.item;
    if (!item) return Object.assign(context, { gone: true });
    const catalog = await getCatalog();
    const table = catalog.table("attachments");
    const { first, base } = this.#context();
    const list = item.system.attachments ?? [];
    const stats = item.system.stats ?? {};
    const info = weaponInfo(item);
    const fits = fitList(table?.items ?? [], stats, base, list);
    const facts = weaponFacts(stats, base);
    const rows = fits.map(f => {
      const bad = f.issues.filter(i => i.level === "bad"), manual = f.issues.filter(i => i.level === "manual");
      const rarity = attachmentRarity({ stats: f.item.fields }, base.rarity);
      return {
        id: f.id, name: f.item.name, section: f.item.section || "General",
        status: f.already ? "already" : bad.length ? "bad" : manual.length ? "manual" : "ok",
        statusText: f.already ? "Fitted" : bad.length ? "Won't fit" : manual.length ? "Check by hand" : "Fits",
        notes: f.issues, canFit: f.ok,
        ld: f.item.fields.LD ?? "", rarity: rarity ?? f.item.fields.Rarity ?? "", cost: money(attachmentCost({ stats: f.item.fields }, base.rarity)),
        effect: effectText(f.item.fields), restriction: Object.entries(f.item.fields).find(([k]) => /^restriction/i.test(k))?.[1] ?? "",
        text: Object.values(f.item.fields).join(" ").toLowerCase()
      };
    });
    const fitted = attachmentRows(item, [...this.actor.items]);
    const totalLd = list.reduce((n, a) => n + attachmentLoad(a), 0);
    return Object.assign(context, {
      weaponName: first.name, unique: facts.unique, melee: facts.melee,
      fitted: fitted.rows.map(r => ({ ...r, costText: money(r.cost), tooltip: r.changes.join(", ") })),
      hasFitted: fitted.rows.length > 0, label: fitted.label,
      totalLd: totalLd > 0 ? `+${totalLd}` : String(totalLd),
      changes: Object.entries(info.attachments.changes).map(([k, v]) => `${k} ${v}`),
      notes: info.attachments.notes,
      rows, sections: [...new Set(rows.map(r => r.section))]
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const root = this.element;
    const search = root.querySelector("[data-filter=search]");
    if (!search) return;
    const only = root.querySelector("[data-filter=fits]");
    const section = root.querySelector("[data-filter=section]");
    const rows = [...root.querySelectorAll("tbody tr[data-text]")];
    const count = root.querySelector("[data-role=count]");
    const apply = () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const tr of rows) {
        const ok = (!q || tr.dataset.text.includes(q))
          && (!only.checked || tr.dataset.status === "ok" || tr.dataset.status === "manual")
          && (!section.value || tr.dataset.section === section.value);
        tr.hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = `${shown} of ${rows.length}`;
    };
    search.addEventListener("input", apply);
    only.addEventListener("change", apply);
    section.addEventListener("change", apply);
    apply();
  }

  async #save(list) {
    const { group } = this.#context();
    await this.actor.updateEmbeddedDocuments("Item", group.map(i => ({ _id: i.id, "system.attachments": list })));
    // Taking off a magazine upgrade can leave the weapon holding more than it can carry
    const clamp = [];
    for (const i of group) {
      const max = weaponInfo(i).capMax;
      if (max != null && i.system.rounds > max) clamp.push({ _id: i.id, "system.rounds": max });
    }
    if (clamp.length) {
      await this.actor.updateEmbeddedDocuments("Item", clamp);
      ui.notifications.warn("The weapon holds fewer rounds without that attachment. The extra rounds are gone from the magazine.");
    }
    this.render();
  }

  /** Fit it for free (found, or handed out). */
  static async #onFit(event, target) { await this.#fit(target.dataset.id); }

  /** Pay for it (price asked; shift-click uses the listed price), then fit it. */
  static async #onBuyFit(event, target) {
    const catalog = await getCatalog();
    const item = catalog.findItem(target.dataset.id);
    if (!item || (this.item.system.attachments ?? []).some(a => a.ref === item.id)) return;
    const unit = attachmentCost({ stats: item.fields }, this.#context().base.rarity) ?? 0;
    await purchase(this.actor, { name: item.name, group: "Attachments", unit, shift: event.shiftKey, note: `for ${this.item.name}`, build: () => this.#fit(item.id) });
  }

  async #fit(id) {
    const catalog = await getCatalog();
    const item = catalog.findItem(id);
    if (!item) return;
    const list = [...(this.item.system.attachments ?? [])];
    if (list.some(a => a.ref === item.id)) return;
    list.push({ uid: foundry.utils.randomID(), ref: item.id, name: item.name, section: item.section ?? "", stats: { ...item.fields } });
    await this.#save(list);
  }

  static async #onUnfit(event, target) {
    await this.#save((this.item.system.attachments ?? []).filter(a => a.uid !== target.dataset.uid));
  }
}
