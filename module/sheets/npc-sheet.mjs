import { activeLoadout, blankAttack, blankLoadout, eliteNotes, loadoutUpdate } from "../npc.mjs";
import { npcAttack } from "../npc-attack.mjs";
import { RANGER } from "../config.mjs";
import { getCatalog } from "../gear/catalog.mjs";
import { withValue } from "../gear/display.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const pct = (v, m) => (m > 0 ? Math.min(100, Math.max(0, Math.round((100 * v) / m))) : 0);
const id = () => foundry.utils.randomID();

/** A loadout number and the sheet field it controls while that loadout is the one in use. */
const LIVE = {
  armorMax: "system.health.armorHp", rating: "system.health.armorRating", resist: "system.health.resist", deflect: "system.health.deflect",
  ablative: "system.health.ablative", shieldMax: "system.health.shieldHp", mitigation: "system.health.shieldHp.mitigation", suit: "system.suit"
};

/** The light NPC sheet: a compact play view with attack buttons, and an edit view for the stat block, loadouts and abilities. */
export class NpcSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "sheet", "actor", "npc"],
    position: { width: 520, height: 640 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      toggleEdit: NpcSheet.#onToggleEdit,
      npcAttack: NpcSheet.#onAttack,
      addAttack: NpcSheet.#onAddAttack,
      deleteAttack: NpcSheet.#onDeleteAttack,
      addLoadout: NpcSheet.#onAddLoadout,
      deleteLoadout: NpcSheet.#onDeleteLoadout,
      addSpecial: NpcSheet.#onAddSpecial,
      deleteSpecial: NpcSheet.#onDeleteSpecial,
      restore: NpcSheet.#onRestore
    }
  };

  static PARTS = { sheet: { template: "systems/ranger/templates/actor/npc-sheet.hbs", scrollable: [".sheet-body"] } };

  _edit = false;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const s = this.document.system, h = s.health;
    const active = activeLoadout(s);
    const bar = (cls, label, value, max, name, maxName) => ({ cls, label, value, max, pct: pct(value, max), name, maxName });
    // in the order damage gets through: shield, ablative plating, armor, then HP
    const bars = [
      ...(h.shieldHp.max > 0 || h.shieldHp.value > 0 ? [bar("shield", "Shield", h.shieldHp.value, h.shieldHp.max, "system.health.shieldHp.value", "system.health.shieldHp.max")] : []),
      ...(h.ablative.max > 0 ? [bar("ablative", "Ablative", h.ablative.value, h.ablative.max, "system.health.ablative.value", "system.health.ablative.max")] : []),
      ...(h.armorHp.max > 0 || h.armorHp.value > 0 ? [bar("armor", "Armor", h.armorHp.value, h.armorHp.max, "system.health.armorHp.value", "system.health.armorHp.max")] : []),
      bar("hp", "HP", h.hp.value, h.hp.max, "system.health.hp.value", "system.health.hp.max")
    ];
    const catalog = await getCatalog();
    const tip = (name, n) => withValue(name, catalog.tagEffect(name)).replace(/\bX\b/g, n);
    const defenses = [
      h.armorRating ? { text: `AR ${h.armorRating}`, tip: "Armor Rating" } : null,
      h.resist ? { text: `Resist ${h.resist}`, tip: tip("Resist X", h.resist) } : null,
      h.hpResist ? { text: `HP Resist ${h.hpResist}`, tip: `HP Resist ${h.hpResist}: deducts ${h.hpResist} damage from every attack that gets through to HP.` } : null,
      h.deflect ? { text: `Deflect ${h.deflect}`, tip: tip("Deflect X", h.deflect) } : null,
      h.shieldHp.mitigation ? { text: `Mitigation ${h.shieldHp.mitigation}`, tip: tip("Mitigation X", h.shieldHp.mitigation) } : null,
      s.suit ? { text: "Suit", tip: catalog.tagEffect("Suit") } : null
    ].filter(Boolean);
    const behaviorKey = String(s.behavior ?? "").trim().split(/[\s,]/)[0].toLowerCase();
    const behaviorTip = RANGER.behaviors[behaviorKey] ?? "";
    return Object.assign(context, {
      actor: this.document, system: s, edit: this._edit && this.isEditable, editable: this.isEditable,
      bars, defenses, behaviorTip, behaviors: Object.keys(RANGER.behaviors), elite: eliteNotes(s),
      loadouts: (s.loadouts ?? []).map((l, i) => ({ ...l, index: i, active: l.id === active?.id })),
      active: active ? { ...active, index: s.loadouts.findIndex(l => l.id === active.id) } : null,
      attacks: (active?.attacks ?? []).map((a, i) => ({
        ...a, index: i, limited: Number(a.ammoMax) > 0,
        summary: [`+${a.hit}`, a.damage, `Pen ${a.pen}`, a.auto > 1 ? `Auto ${a.auto}` : "", a.range ? `Range ${a.range}` : "", a.recoil ? `Recoil ${a.recoil}` : ""].filter(Boolean).join(" · ")
      })),
      special: s.special ?? [], hasLoadouts: (s.loadouts ?? []).length > 0
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.querySelectorAll("[data-npc]").forEach(el => el.addEventListener("change", ev => this.#onField(ev)));
    this.element.querySelector("[data-loadout-select]")?.addEventListener("change", ev => this.#switchLoadout(ev.currentTarget.value));
  }

  /** An edit inside one of the lists (an attack, a loadout, an ability): rewrite that list. */
  async #onField(event) {
    event.stopPropagation();
    const el = event.currentTarget;
    const path = el.dataset.npc.split(".");
    const root = path[0];
    const data = foundry.utils.deepClone(this.document.system[root] ?? []);
    let node = data;
    for (const k of path.slice(1, -1)) node = node[k];
    const key = path.at(-1), old = node[key];
    const value = el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? 0 : Number(el.value)) : el.value;
    node[key] = value;
    const update = { [`system.${root}`]: data };
    // numbers on the loadout in use also change the NPC's live armor and shield
    if (root === "loadouts" && path.length === 3 && LIVE[key]) {
      const l = data[Number(path[1])];
      if (l.id === this.document.system.activeLoadout || (!this.document.system.activeLoadout && Number(path[1]) === 0)) Object.assign(update, this.#live(key, value, old));
    }
    await this.document.update(update);
  }

  #live(key, value, old) {
    const base = LIVE[key], h = this.document.system.health;
    if (["armorMax", "ablative", "shieldMax"].includes(key)) {
      const pool = key === "armorMax" ? h.armorHp : key === "ablative" ? h.ablative : h.shieldHp;
      const full = pool.value >= pool.max; // a pool that was full stays full
      return { [`${base}.max`]: Math.max(0, Number(value) || 0), ...(full || pool.value > value ? { [`${base}.value`]: Math.max(0, Number(value) || 0) } : {}) };
    }
    return { [base]: key === "suit" ? !!value : Number(value) || 0 };
  }

  async #switchLoadout(loadoutId) {
    const l = (this.document.system.loadouts ?? []).find(x => x.id === loadoutId);
    if (l) await this.document.update(loadoutUpdate(l));
  }

  static #onToggleEdit() { this._edit = !this._edit; this.render(); }

  static async #onAttack(event, target) {
    await npcAttack(this.document, target.closest("[data-attack-id]").dataset.attackId);
    this.render();
  }

  /** The loadout list, created on first use so a new NPC can just start adding attacks. */
  #loadoutsWithOne() {
    const list = foundry.utils.deepClone(this.document.system.loadouts ?? []);
    if (!list.length) list.push({ ...blankLoadout(id(), id()), attacks: [] });
    return list;
  }

  static async #onAddAttack() {
    const list = this.#loadoutsWithOne();
    const l = list.find(x => x.id === this.document.system.activeLoadout) ?? list[0];
    l.attacks.push(blankAttack(id()));
    await this.document.update({ "system.loadouts": list, ...(this.document.system.activeLoadout ? {} : { "system.activeLoadout": l.id }) });
  }

  static async #onDeleteAttack(event, target) {
    const list = this.#loadoutsWithOne();
    const l = list.find(x => x.id === this.document.system.activeLoadout) ?? list[0];
    l.attacks = l.attacks.filter(a => a.id !== target.closest("[data-attack-id]").dataset.attackId);
    await this.document.update({ "system.loadouts": list });
  }

  static async #onAddLoadout() {
    const list = this.#loadoutsWithOne();
    const from = list.find(x => x.id === this.document.system.activeLoadout) ?? list[0];
    const copy = foundry.utils.deepClone(from);
    // a copy of the current set to start from (new ids, so edits don't touch the original)
    Object.assign(copy, { id: id(), name: `${from.name} (copy)` });
    copy.attacks = copy.attacks.map(a => ({ ...a, id: id() }));
    list.push(copy);
    await this.document.update({ "system.loadouts": list, ...loadoutUpdate(copy) });
  }

  static async #onDeleteLoadout() {
    const list = this.document.system.loadouts ?? [];
    if (list.length < 2) return ui.notifications.warn("An NPC needs at least one loadout. Rename or edit this one instead.");
    const gone = this.document.system.activeLoadout || list[0].id;
    const left = foundry.utils.deepClone(list).filter(l => l.id !== gone);
    await this.document.update({ "system.loadouts": left, ...loadoutUpdate(left[0]) });
  }

  static async #onAddSpecial() {
    const list = foundry.utils.deepClone(this.document.system.special ?? []);
    list.push({ id: id(), name: "New ability", text: "" });
    await this.document.update({ "system.special": list });
  }

  static async #onDeleteSpecial(event, target) {
    const i = Number(target.dataset.index);
    await this.document.update({ "system.special": (this.document.system.special ?? []).filter((_, k) => k !== i) });
  }

  /** HP, armor, shield and ablative back to full; attacks' ammo reloaded. */
  static async #onRestore() {
    const s = this.document.system, h = s.health;
    const loadouts = foundry.utils.deepClone(s.loadouts ?? []);
    for (const l of loadouts) for (const a of l.attacks) if (Number(a.ammoMax) > 0) a.ammo = a.ammoMax;
    await this.document.update({
      "system.health.hp.value": h.hp.max, "system.health.armorHp.value": h.armorHp.max, "system.health.shieldHp.value": h.shieldHp.max,
      "system.health.ablative.value": h.ablative.max, "system.loadouts": loadouts
    });
  }
}

