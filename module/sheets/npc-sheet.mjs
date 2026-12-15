import { activeLoadout, blankAttack, blankLoadout, customLoadout, eliteNotes, gearIds, itemAttackInfo } from "../npc.mjs";
import { activateLoadout, restoreGear, setInLoadout } from "../npc-gear.mjs";
import { GearLibrary } from "../apps/library.mjs";
import { AttachmentPicker } from "../apps/attachments.mjs";
import { reloadWeapon, unloadWeapon } from "../reload.mjs";
import { weaponInfo } from "../gear/weapon.mjs";
import { tagList } from "../gear/display.mjs";
import { npcAttack } from "../npc-attack.mjs";
import { dualWieldAttack, setDualWield, flagged } from "../dual-wield.mjs";
import { canDualWield } from "../attack.mjs";
import { takeDamage } from "../take-damage.mjs";
import * as dice from "../dice.mjs";
import { promptRoll } from "../roll-prompt.mjs";
import { RANGER } from "../config.mjs";
import { getCatalog } from "../gear/catalog.mjs";
import { withValue } from "../gear/display.mjs";

const CUSTOM = "__custom";
const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const pct = (v, m) => (m > 0 ? Math.min(100, Math.max(0, Math.round((100 * v) / m))) : 0);
const id = () => foundry.utils.randomID();

/** A loadout number and the sheet field it controls while that loadout is the one in use. */
const LIVE = {
  armorMax: "system.health.armorHp", rating: "system.health.armorRating", resist: "system.health.resist", deflect: "system.health.deflect",
  ablative: "system.health.ablative", shieldAblative: "system.health.shieldAblative", shieldMax: "system.health.shieldHp", mitigation: "system.health.shieldHp.mitigation", suit: "system.suit"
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
      dualAttack: NpcSheet.#onDualAttack,
      toggleDual: NpcSheet.#onToggleDual,
      rollAttr: NpcSheet.#onRollAttr,
      takeDamage: NpcSheet.#onTakeDamage,
      addAttack: NpcSheet.#onAddAttack,
      deleteAttack: NpcSheet.#onDeleteAttack,
      addLoadout: NpcSheet.#onAddLoadout,
      deleteLoadout: NpcSheet.#onDeleteLoadout,
      addSpecial: NpcSheet.#onAddSpecial,
      deleteSpecial: NpcSheet.#onDeleteSpecial,
      restore: NpcSheet.#onRestore,
      addGear: NpcSheet.#onAddGear,
      toggleGear: NpcSheet.#onToggleGear,
      removeGear: NpcSheet.#onRemoveGear,
      reloadGear: NpcSheet.#onReloadGear,
      reloadAttack: NpcSheet.#onReloadAttack,
      unloadGear: NpcSheet.#onUnloadGear,
      openAttachments: NpcSheet.#onAttachments
    }
  };

  static PARTS = { sheet: { template: "systems/ranger/templates/actor/npc-sheet.hbs", scrollable: [".sheet-body"] } };

  _edit = false;
  _libraries = {};
  _pickers = {};

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const s = this.document.system, h = s.health;
    const active = activeLoadout(s);
    const bar = (cls, label, value, max, name, maxName) => ({ cls, label, value, max, pct: pct(value, max), name, maxName });
    // in the order damage gets through: shield ablative, shield, ablative plating, armor, then HP
    const bars = [
      ...(h.shieldAblative?.max > 0 ? [bar("shield-ablative", "Shield ablative", h.shieldAblative.value, h.shieldAblative.max, "system.health.shieldAblative.value", "system.health.shieldAblative.max")] : []),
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
      special: s.special ?? [], attributes: Object.entries(RANGER.attributes).map(([key, label]) => ({ key, label, short: label.slice(0, 3), value: s.attrs?.[key] ?? 0 })), hasLoadouts: (s.loadouts ?? []).length > 0, showLoadouts: !!s.humanoid || (s.loadouts ?? []).length > 1, hasCustom: (s.loadouts ?? []).some(l => l.custom),
      gear: this.#gearRows(active, catalog), gearAttacks: this.#gearAttacks(active, catalog), infiniteAmmo: !!s.infiniteAmmo,
      dualReady: !!s.humanoid && flagged(this.document).length >= 2
    });
  }

  /** Every weapon, armor, shield and ammo stack the NPC carries, and whether the loadout in use includes it. */
  #gearRows(active, catalog) {
    const ids = gearIds(active);
    const infinite = !!this.document.system.infiniteAmmo; // ammo stacks aren't tracked, so they aren't listed
    return this.document.items.filter(i => ["weapon", "armor", "shield", ...(infinite ? [] : ["ammo"])].includes(i.type)).map(i => ({
      id: i.id, name: i.name, type: i.type, isWeapon: i.type === "weapon", ammo: i.type === "ammo", wearable: ["armor", "shield"].includes(i.type),
      inLoadout: ids.has(i.id), npcHit: i.system.npcHit ?? 0, current: i.system.current ?? 0, hasMods: i.type === "weapon",
      mods: i.type === "weapon" ? (i.system.attachments ?? []).length : 0
    }));
  }

  /** The weapons in the loadout in use, with their catalog stats (attachments and loaded ammo included). */
  #gearAttacks(active, catalog) {
    const ids = gearIds(active);
    return this.document.items.filter(i => i.type === "weapon" && ids.has(i.id)).map(i => {
      const w = weaponInfo(i), info = itemAttackInfo(w, i.system.npcHit);
      const tagsKey = Object.keys(w.stats ?? {}).find(k => /tags/i.test(k));
      return {
        id: i.id, name: i.name, melee: info.melee, dualOk: !!this.document.system.humanoid && canDualWield(w) && !(i.system.profile?.index > 0), dual: !!i.system.dualWield, limited: info.ammoMax > 0, ammo: info.ammo, ammoMax: info.ammoMax, canReload: w.capMax != null && !info.melee,
        loadedAmmo: w.ammo?.name ?? "", mods: (i.system.attachments ?? []).length, modsLabel: `${(i.system.attachments ?? []).length} mod${(i.system.attachments ?? []).length === 1 ? "" : "s"}`,
        summary: [`${info.hit >= 0 ? "+" : ""}${info.hit}`, info.damage, `Pen ${info.pen}`, info.auto > 1 ? `Auto ${info.auto}` : "", info.range ? `Range ${info.range}` : "", info.recoil ? `Recoil ${info.recoil}` : ""].filter(Boolean).join(" · "),
        tags: tagsKey ? String(w.stats[tagsKey] ?? "") : ""
      };
    });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.querySelectorAll("[data-npc]").forEach(el => el.addEventListener("change", ev => this.#onField(ev)));
    this.element.querySelector("[data-loadout-select]")?.addEventListener("change", ev => this.#switchLoadout(ev.currentTarget.value));
    // a catalog weapon's skill modifier
    this.element.querySelectorAll("[data-gear-hit]").forEach(el => el.addEventListener("change", ev => {
      ev.stopPropagation();
      this.document.items.get(el.closest("[data-item-id]")?.dataset.itemId)?.update({ "system.npcHit": Math.trunc(Number(el.value)) || 0 });
    }));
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
    if (["armorMax", "ablative", "shieldMax", "shieldAblative"].includes(key)) {
      const pool = key === "armorMax" ? h.armorHp : key === "ablative" ? h.ablative : key === "shieldAblative" ? h.shieldAblative : h.shieldHp;
      const full = pool.value >= pool.max; // a pool that was full stays full
      return { [`${base}.max`]: Math.max(0, Number(value) || 0), ...(full || pool.value > value ? { [`${base}.value`]: Math.max(0, Number(value) || 0) } : {}) };
    }
    return { [base]: key === "suit" ? !!value : Number(value) || 0 };
  }

  async #switchLoadout(loadoutId) {
    let l = (this.document.system.loadouts ?? []).find(x => x.id === loadoutId);
    if (!l && loadoutId === CUSTOM) { // the first time Custom is picked: an empty set, so none of the preset attacks or gear come along
      l = customLoadout(id());
      await this.document.update({ "system.loadouts": [...foundry.utils.deepClone(this.document.system.loadouts ?? []), l] });
    }
    if (l) await activateLoadout(this.document, l);
  }

  static #onToggleEdit() { this._edit = !this._edit; this.render(); }

  /** An attribute check: 3d6 + the attribute, like a character's. */
  static async #onRollAttr(event, target) {
    const key = target.dataset.attr, label = RANGER.attributes[key], base = this.document.system.attrs[key] ?? 0;
    const r = await promptRoll({ title: `${label} check`, base });
    if (r) await dice.check(this.document, { label, mod: base, bonus: r.bonus, mode: r.mode });
  }

  static async #onTakeDamage() { await takeDamage(this.document); }

  /** Tick or untick a weapon as dual wielded (two at most, no Two-Handed or Thrown weapons). */
  static async #onToggleDual(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    const ok = await setDualWield(this.document, item, !!target.checked);
    if (!ok) target.checked = !target.checked;
    this.render();
  }

  /** A full attack with each dual wielded weapon, one attack window after another. */
  static async #onDualAttack() {
    await dualWieldAttack(this.document);
    this.render();
  }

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
    await this.document.update({ "system.loadouts": list });
    await activateLoadout(this.document, copy);
  }

  static async #onDeleteLoadout() {
    const list = this.document.system.loadouts ?? [];
    if (list.length < 2) return ui.notifications.warn("An NPC needs at least one loadout. Rename or edit this one instead.");
    const gone = this.document.system.activeLoadout || list[0].id;
    const left = foundry.utils.deepClone(list).filter(l => l.id !== gone);
    await this.document.update({ "system.loadouts": left });
    await activateLoadout(this.document, left[0]);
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
    await restoreGear(this.document);
    await this.document.update({
      "system.health.hp.value": h.hp.max, "system.health.armorHp.value": h.armorHp.max, "system.health.shieldHp.value": h.shieldHp.max,
      "system.health.ablative.value": h.ablative.max, "system.health.shieldAblative.value": h.shieldAblative?.max ?? 0, "system.loadouts": loadouts
    });
  }

  static #onAddGear(event, target) {
    const kind = target.dataset.kind;
    (this._libraries[kind] ??= new GearLibrary(this.document, kind)).render({ force: true });
  }

  static async #onToggleGear(event, target) {
    const id = target.closest("[data-item-id]").dataset.itemId;
    await setInLoadout(this.document, id, target.checked ?? !gearIds(activeLoadout(this.document.system)).has(id));
  }

  static async #onRemoveGear(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    const loadouts = foundry.utils.deepClone(this.document.system.loadouts ?? []);
    for (const l of loadouts) l.gear = (l.gear ?? []).filter(x => x !== item.id);
    await item.delete();
    await this.document.update({ "system.loadouts": loadouts });
  }

  static async #onReloadGear(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    // with unlimited ammo a reload just fills the weapon again
    if (this.document.system.infiniteAmmo) {
      const cap = weaponInfo(item).capMax;
      if (cap > 0) await item.update({ "system.rounds": cap, "system.reloadProgress": 0 });
      return;
    }
    await reloadWeapon(this.document, item);
  }

  /** Reload a typed attack: back to its full ammo. */
  static async #onReloadAttack(event, target) {
    const list = foundry.utils.deepClone(this.document.system.loadouts ?? []);
    const id = target.closest("[data-attack-id]").dataset.attackId;
    for (const l of list) for (const a of l.attacks) if (a.id === id && Number(a.ammoMax) > 0) a.ammo = a.ammoMax;
    await this.document.update({ "system.loadouts": list });
  }

  static async #onUnloadGear(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await unloadWeapon(this.document, item);
  }

  static #onAttachments(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId, item = this.document.items.get(id);
    if (item) (this._pickers[id] ??= new AttachmentPicker(this.document, item)).render({ force: true });
  }
}
