import { RANGER } from "../config.mjs";
import * as dice from "../dice.mjs";
import { promptRoll } from "../roll-prompt.mjs";
import { levelUp, levelDown, attributeBudget, skillBudget } from "../rules.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "skills", label: "Skills" },
  { id: "certs", label: "Certifications" },
  { id: "notes", label: "Notes" }
];

const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const pct = (v, m) => (m > 0 ? Math.min(100, Math.max(0, Math.round((100 * v) / m))) : 0);
const shortWeapon = label => label.replace(/^Weapons \((.*)\)$/, "$1");

export class RangerSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "sheet", "actor"],
    position: { width: 780, height: 800 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      switchTab: RangerSheet.#onSwitchTab,
      rollSkill: RangerSheet.#onRollSkill,
      rollAttr: RangerSheet.#onRollAttr,
      rollWeapon: RangerSheet.#onRollWeapon,
      setRole: RangerSheet.#onSetRole,
      levelUp: RangerSheet.#onLevelUp,
      levelDown: RangerSheet.#onLevelDown,
      spendLuck: RangerSheet.#onSpendLuck,
      createCert: RangerSheet.#onCreateCert,
      openItem: RangerSheet.#onOpenItem,
      deleteItem: RangerSheet.#onDeleteItem
    }
  };

  static PARTS = {
    sheet: { template: "systems/ranger/templates/actor/ranger-sheet.hbs", scrollable: [".sheet-body"] }
  };

  _tab = "overview";

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.document.system;
    const d = system.derived;

    const skillRows = Object.entries(RANGER.skills).map(([key, s]) => {
      const presBonus = s.pres ? d.pres : 0;
      const note = [s.pres ? `${signed(d.pres)} Pres` : "", s.rep ? "+Rep" : ""].filter(Boolean).join(", ");
      return {
        key, label: s.label, note, value: system.skills[key], total: system.skills[key] + presBonus,
        desc: s.pres ? `${s.desc} (Presence ${signed(d.pres)} is added to this roll.)` : s.desc
      };
    });
    const manual = system.weapons.manual;
    const weaponRows = Object.entries(RANGER.weaponSkills).map(([key, s]) => ({
      key, label: s.label, short: shortWeapon(s.label), desc: s.desc,
      value: d.weaponSkills[key],
      raw: system.skills[key],
      isMain: !manual && system.weapons.main === key,
      isSecondary: !manual && system.weapons.secondary === key
    })).map(r => ({ ...r, hasRole: r.isMain || r.isSecondary }));
    const h = system.health;
    const bars = [
      { cls: "hp", label: "HP", value: h.hp.value, max: d.maxHP, valueName: "system.health.hp.value" },
      { cls: "armor", label: "Armor HP", value: h.armorHp.value, max: h.armorHp.max, valueName: "system.health.armorHp.value", maxName: "system.health.armorHp.max", maxEditable: true },
      { cls: "shield", label: "Shield HP", value: h.shieldHp.value, max: h.shieldHp.max, valueName: "system.health.shieldHp.value", maxName: "system.health.shieldHp.max", maxEditable: true },
      { cls: "wounds", label: "Wounds", value: h.wounds, max: d.maxWounds, valueName: "system.health.wounds" }
    ].map(b => ({ ...b, pct: pct(b.value, b.max) }));
    const skillSpent = Object.keys(RANGER.skills).reduce((n, k) => n + system.skills[k], 0);
    const attrSpent = Object.keys(RANGER.attributes).reduce((n, k) => n + system.attrs[k], 0);

    return Object.assign(context, {
      actor: this.document,
      system,
      derived: d,
      editable: this.isEditable,
      tabs: TABS.map(t => ({ ...t, active: t.id === this._tab })),
      show: Object.fromEntries(TABS.map(t => [t.id, t.id === this._tab])),
      attributes: Object.entries(RANGER.attributes).map(([key, label]) => ({ key, label, value: system.attrs[key] })),
      bonusStats: Object.entries(RANGER.bonusStats).map(([key, label]) => ({ key, label, value: system.bonus[key] })),
      skillRows, weaponRows, bars, manualWeapons: manual,
      certs: this.document.items.filter(i => i.type === "certification"),
      luckUses: RANGER.luckUses,
      atMaxLevel: system.level >= RANGER.maxLevel,
      canLevelDown: system.level > 1,
      mainSkill: system.level + 1,
      budgets: {
        attrSpent, attrBudget: attributeBudget(system.level),
        skillSpent, skillBudget: skillBudget(system.level, system.attrs.wits)
      }
    });
  }

  /* ------------------------------ actions ------------------------------ */

  static #onSwitchTab(event, target) {
    this._tab = target.dataset.tab;
    this.render();
  }

  static async #onRollSkill(event, target) {
    const key = target.dataset.skill;
    const def = RANGER.skills[key];
    const base = this.document.system.skills[key];
    const extras = def.pres ? [{ label: "Pres", value: this.document.system.derived.pres }] : [];
    const parts = [{ label: "Score", value: base }, ...extras];
    const r = await promptRoll({ title: `${def.label} check`, base: base + extras.reduce((n, e) => n + e.value, 0), parts, hint: def.desc });
    if (r) await dice.check(this.document, { label: def.label, mod: base, extras, bonus: r.bonus, mode: r.mode });
  }

  static async #onRollAttr(event, target) {
    const key = target.dataset.attr;
    const label = RANGER.attributes[key];
    const base = this.document.system.attrs[key];
    const r = await promptRoll({ title: `${label} check`, base });
    if (r) await dice.check(this.document, { label, mod: base, bonus: r.bonus, mode: r.mode });
  }

  static async #onRollWeapon(event, target) {
    const key = target.dataset.skill;
    const def = RANGER.weaponSkills[key];
    const base = this.document.system.derived.weaponSkills[key];
    const r = await promptRoll({ title: `${def.label} attack`, base, hint: def.desc });
    if (r) await dice.attack(this.document, { label: def.label, skill: base, bonus: r.bonus, mode: r.mode });
  }

  /** Toggle a weapon skill as main or secondary (a skill can hold only one role). */
  static async #onSetRole(event, target) {
    const { key, role } = target.dataset;
    const w = this.document.system.weapons;
    const other = role === "main" ? "secondary" : "main";
    const update = {};
    if (w[role] === key) update[`system.weapons.${role}`] = "";
    else {
      update[`system.weapons.${role}`] = key;
      if (w[other] === key) update[`system.weapons.${other}`] = "";
    }
    await this.document.update(update);
  }

  static async #onLevelUp() {
    const result = levelUp(this.document.system);
    if (!result) return;
    await this.document.update(result.update);
    ui.notifications.info(result.messages.join(" · "));
  }

  static async #onLevelDown() {
    const update = levelDown(this.document.system);
    if (!update) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Undo level" },
      content: `<p>Go back to level ${this.document.system.level - 1}? This removes that level's certification points.</p>`
    });
    if (ok) await this.document.update(update);
  }

  static async #onSpendLuck() {
    const luck = this.document.system.luck;
    if (luck <= 0) return ui.notifications.warn("No Luck remaining.");
    await this.document.update({ "system.luck": luck - 1 });
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.document }),
      content: `<p><strong>${this.document.name}</strong> spends a Luck point (${luck - 1} left).</p>`
    });
  }

  static async #onCreateCert() {
    await this.document.createEmbeddedDocuments("Item", [{ name: "New certification", type: "certification" }]);
  }

  static #onOpenItem(event, target) {
    this.document.items.get(target.closest("[data-item-id]").dataset.itemId)?.sheet.render(true);
  }

  static async #onDeleteItem(event, target) {
    await this.document.items.get(target.closest("[data-item-id]").dataset.itemId)?.delete();
  }
}
