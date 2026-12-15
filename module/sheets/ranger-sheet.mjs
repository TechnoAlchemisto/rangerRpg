import { RANGER } from "../config.mjs";
import * as dice from "../dice.mjs";
import { promptRoll } from "../roll-prompt.mjs";
import { levelUp, levelDown, attributeBudget, skillBudget, unspentPoints, loadAlert, statBreakdown, statTip } from "../rules.mjs";
import { getCatalog } from "../gear/catalog.mjs";
import { gearRow, ammoRow } from "../gear/display.mjs";
import { GearLibrary } from "../apps/library.mjs";
import { AttachmentPicker } from "../apps/attachments.mjs";
import { promptDebug } from "../apps/debug-dialog.mjs";
import { promptNote } from "../apps/note-dialog.mjs";
import { dualWieldAttack, setDualWield } from "../dual-wield.mjs";
import { markRepaired, resolveJam } from "../malfunction.mjs";
import { clearComplication, vehicleDamage, vehicleView } from "../vehicle-actions.mjs";
import { money as moneyText, newestFirst, openingBalance, spentByGroup } from "../ledger.mjs";
import { adjustCash, deleteEntry, deleteWithRefund, sellAttachments, sellItem } from "../shop.mjs";
import { editProfile } from "../edit-profile.mjs";
import { editModifiers } from "../apps/modifiers-dialog.mjs";
import { isBlastPoncho } from "../poncho.mjs";
import { fitLooseAttachment } from "../fit-loose.mjs";
import { toggleEquipped, wornWithTag, CLUMSY_SKILLS, CLUMSY_TEXT } from "../equip.mjs";
import { openItemMenu } from "../item-menu.mjs";
import { CertLibrary } from "../apps/cert-library.mjs";
import { certCardHtml, costLine, requirementLines } from "../certs.mjs";
import { weaponCardHtml } from "../weapon-card.mjs";
import { logRows, purgeDamageLogs } from "../damage-log.mjs";
import { option, optionsOf } from "../options.mjs";
import { overviewWeaponItems } from "../overview-weapons.mjs";
import { splitChunks } from "../vehicles.mjs";
import { debugOf } from "../attack-roll.mjs";
import { attachmentTotals } from "../attachments.mjs";
import { weaponCount, weaponInfo } from "../gear/weapon.mjs";
import { rollWeaponAttack } from "../attack-roll.mjs";
import { reloadWeapon, cancelReload, unloadWeapon } from "../reload.mjs";
import { ammoClassesIn } from "../ammo.mjs";
import { takeDamage } from "../take-damage.mjs";
import { downState, endureOrCollapse, clingToLife } from "../endure.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "skills", label: "Skills" },
  { id: "weapons", label: "Weapons & ammo" },
  { id: "armor", label: "Armor & shields" },
  { id: "backpack", label: "Backpack & gear" },
  { id: "vehicles", label: "Vehicles" },
  { id: "certs", label: "Certifications" },
  { id: "notes", label: "Notes & economy" }
];

const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const money = n => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** The three inventory tabs: which item types they list and which library / custom item they offer. */
const GEAR_TABS = {
  weapons: { title: "Weapons", types: ["weapon"], library: "weapons", custom: "weapon", customLabel: "Add custom weapon", showQty: false, isWeapons: true, colspan: 7 },
  armor: { title: "Armor", types: ["armor"], library: "armor", table: "armor", custom: "armor", customLabel: "Add custom armor", showQty: false, colspan: 5, isArmor: true },
  shields: { title: "Shields", types: ["shield"], library: "armor", table: "shields", custom: "shield", customLabel: "Add custom shield", showQty: false, colspan: 5 },
  backpack: { title: "Backpack and misc. gear", types: ["gear", "mt"], library: "backpack", custom: "gear", customLabel: "Add custom item", showQty: true, colspan: 6 }
};
const SECTIONS = { weapons: ["weapons"], armor: ["armor", "shields"], backpack: ["backpack"] };
const pct = (v, m) => (m > 0 ? Math.min(100, Math.max(0, Math.round((100 * v) / m))) : 0);
const shortWeapon = label => label.replace(/^Weapons \((.*)\)$/, "$1");

export class RangerSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["ranger", "sheet", "actor"],
    position: { width: 1040, height: 800 },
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
      adjustLuck: RangerSheet.#onAdjustLuck,
      createCert: RangerSheet.#onCreateCert,
      openCertLibrary: RangerSheet.#onOpenCertLibrary,
      showCert: RangerSheet.#onShowCert,
      certMenu: RangerSheet.#onCertMenu,
      toggleCertUsed: RangerSheet.#onToggleCertUsed,
      resetCertUses: RangerSheet.#onResetCertUses,
      openItem: RangerSheet.#onOpenItem,
      deleteItem: RangerSheet.#onDeleteItem,
      deleteGear: RangerSheet.#onDeleteGear,
      toggleStats: RangerSheet.#onToggleStats,
      openLibrary: RangerSheet.#onOpenLibrary,
      openAttachments: RangerSheet.#onOpenAttachments,
      dualAttack: RangerSheet.#onDualAttack,
      resolveJam: RangerSheet.#onResolveJam,
      vehicleDamage(event, target) { return RangerSheet.#onVehicle.call(this, vehicleDamage, event, target); }, // Foundry calls actions with the sheet as this
      clearComplication: RangerSheet.#onClearComplication,
      itemMenu: RangerSheet.#onItemMenu,
      openShop: RangerSheet.#onOpenShop,
      cashButton: RangerSheet.#onCash,
      deleteEntry: RangerSheet.#onDeleteEntry,
      toggleEquip: RangerSheet.#onToggleEquip,
      fitLoose: RangerSheet.#onFitLoose,
      markRepaired: RangerSheet.#onMarkRepaired,
      openDebug: RangerSheet.#onOpenDebug,
      addCustom: RangerSheet.#onAddCustom,
      rollAttack: RangerSheet.#onRollAttack,
      reloadWeapon: RangerSheet.#onReload,
      showWeapon: RangerSheet.#onShowWeapon,
      openAmmoShop: RangerSheet.#onOpenAmmoShop,
      cancelReload: RangerSheet.#onCancelReload,
      unloadWeapon: RangerSheet.#onUnload,
      takeDamage: RangerSheet.#onTakeDamage,
      endureOrCollapse: RangerSheet.#onEndure,
      clingToLife: RangerSheet.#onCling
    }
  };

  static PARTS = {
    sheet: { template: "systems/ranger/templates/actor/ranger-sheet.hbs", scrollable: [".sheet-body"] }
  };

  #statParts = {};
  _tab = "overview";
  _showStats = true;
  _libraries = {};
  _attachmentPickers = {};

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.document.system;
    const d = system.derived;

    this.#statParts = statBreakdown(system, d);
    const sup = debugOf(this.document); // Debug settings can hide whole kinds of alert
    const curLoad = sup.suppressLoad ? null : (a => a && d.simpleLoad ? { ...a, title: "Overweight is ticked (Simple Load)" } : a)(loadAlert(d.effectiveLoad ?? d.load, d.maxLoad));
    const clumsy = sup.suppressClumsy ? [] : wornWithTag(this.document.items, "clumsy");
    const skillRows = Object.entries(RANGER.skills).map(([key, s]) => {
      const presBonus = s.pres ? d.pres : 0;
      const note = [s.pres ? `${signed(d.pres)} Pres` : "", s.rep ? "+Rep" : ""].filter(Boolean).join(", ");
      return {
        key, label: s.label, note, value: system.skills[key], total: system.skills[key] + presBonus,
        clumsyFlag: clumsy.length && CLUMSY_SKILLS.includes(key) ? CLUMSY_TEXT(clumsy) : "",
        loadFlag: key === "stealth" || key === "athletics" ? this.#loadFlags(curLoad, d)?.skill : "",
        desc: s.pres ? `${s.desc} (Presence ${signed(d.pres)} is added to this roll.)` : s.desc
      };
    });
    const manual = system.weapons.manual;
    const weaponRows = Object.entries(RANGER.weaponSkills).map(([key, s]) => ({
      key, label: s.label, short: shortWeapon(s.label), desc: s.desc,
      value: d.weaponSkills[key],
      raw: system.skills[key],
      isMain: !manual && system.weapons.main === key,
      isSecondary: !manual && system.weapons.secondary === key,
      isThird: !manual && d.crossTraining >= 2 && system.weapons.third === key,
      note: d.weaponNotes?.[key] ?? ""
    })).map(r => ({ ...r, hasRole: r.isMain || r.isSecondary || r.isThird }));
    const catalog = await getCatalog();
    // the Armor tab holds two sections (armor, then shields); the others hold one
    const invSections = (SECTIONS[this._tab] ?? []).map(key => {
      const gearTab = GEAR_TABS[key];
      const items = this.document.items.filter(i => gearTab.types.includes(i.type));
      return {
        ...gearTab, isBackpack: key === "backpack",
        rows: items.map(i => gearRow(i, catalog, { ammoClasses: ammoClassesIn(catalog.table("ammo")), items: [...this.document.items], simpleAmmo: option("simpleAmmo", this.document) })),
        load: items.filter(i => !i.system.ignoreLoad).reduce((n, i) => n + (gearTab.showQty ? i.system.qty : weaponCount(i)) * i.system.load + (i.type === "weapon" ? attachmentTotals(i.system).load : 0), 0)
      };
    });
    const vehicleRows = this._tab === "vehicles" ? this.document.items.filter(i => i.type === "vehicle").map(vehicleView) : [];
    const ammoItems = this._tab === "weapons" ? this.document.items.filter(i => i.type === "ammo") : [];

    const h = system.health;
    const bars = [
      // the shield's ablative chunks take hits before its HP
      ...(h.shieldAblative?.max > 0 ? [{ cls: "shield-ablative", label: "Shield ablative", value: h.shieldAblative.value, max: h.shieldAblative.max, valueName: "system.health.shieldAblative.value", maxName: "system.health.shieldAblative.max", maxEditable: true }] : []),
      { cls: "shield", label: "Shield HP", value: h.shieldHp.value, max: h.shieldHp.max, valueName: "system.health.shieldHp.value", maxName: "system.health.shieldHp.max", maxEditable: true },
      // Ablative plating counts uses, not HP, and only matters while ablative armor is worn
      ...(h.ablative?.max > 0 ? [{ cls: "ablative", label: "Ablative uses", value: h.ablative.value, max: h.ablative.max, valueName: "system.health.ablative.value", maxName: "system.health.ablative.max", maxEditable: true }] : []),
      { cls: "armor", label: "Armor HP", value: h.armorHp.value, max: h.armorHp.max, valueName: "system.health.armorHp.value", maxName: "system.health.armorHp.max", maxEditable: true },
      { cls: "hp", label: "HP", value: h.hp.value, max: d.maxHP, valueName: "system.health.hp.value" },
      { cls: "wounds", label: "Wounds", value: h.wounds, max: d.maxWounds, valueName: "system.health.wounds" }
    ].map(b => ({
      ...b,
      pct: pct(b.value, b.max),
      armorFields: b.cls === "armor", shieldFields: b.cls === "shield",
      // Wounds are counted one at a time, so they show as chunks rather than a smooth bar.
      skull: b.cls === "wounds" && b.max > 0 && b.value >= b.max,
      chunks: ["wounds", "ablative", "shield-ablative"].includes(b.cls) ? Array.from({ length: Math.max(0, Math.min(40, Math.trunc(b.max) || 0)) }, (_, i) => ({ on: i < b.value })) : null
    }));
    const skillSpent = Object.keys(RANGER.skills).reduce((n, k) => n + system.skills[k], 0);
    const attrSpent = Object.keys(RANGER.attributes).reduce((n, k) => n + system.attrs[k], 0);

    const down = downState(system, d);
    return Object.assign(context, {
      down,
      actor: this.document,
      system,
      derived: d,
      editable: this.isEditable,
      tabs: TABS.map(t => ({ ...t, active: t.id === this._tab })),
      show: Object.fromEntries(TABS.map(t => [t.id, t.id === this._tab])),
      attributes: Object.entries(RANGER.attributes).map(([key, label]) => ({ key, label, value: system.attrs[key], clumsyFlag: key === "agi" && clumsy.length ? CLUMSY_TEXT(clumsy) : "" })),
      bonusStats: Object.entries(RANGER.bonusStats).map(([key, label]) => ({ key, label, value: system.bonus[key], tip: statTip(this.#statParts[key], d[key]) })),
      presTip: statTip(this.#statParts.pres, d.pres), meleePenTip: statTip(this.#statParts.meleePen, d.meleePen),
      skillRows, weaponRows, bars, manualWeapons: manual, crossTraining: d.crossTraining >= 2,
      invSections, vehicleRows, showStats: this._showStats,
      ...(this._tab === "notes" ? this.#ledgerContext() : { ledger: [], spentGroups: [], opening: "" }),
      spendingOpen: !!this._spendingOpen,
      damageLog: this._tab === "notes" ? (v => ({ ...v, single: v.total === 1, hiddenSingle: v.hidden === 1, rows: v.rows.map(r => ({ ...r, when: new Date(r.t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) })) }))(logRows(this.document.getFlag("ranger", "damageLog"))) : null, logOpen: !!this._logOpen,
      overviewWeapons: this._tab === "overview" ? await this.#overviewWeapons() : [], overviewOpen: this._weaponsOpen ?? true,
      reloading: this.document.items
        .filter(i => i.type === "weapon" && i.system.reloadProgress > 0)
        .map(i => ({ name: i.name, progress: i.system.reloadProgress, need: weaponInfo(i).longReload })),
      ammoRows: ammoItems.map(i => ammoRow(i, catalog)),
      ammoLoad: d.ammoLoad,
      debugOn: Object.entries(debugOf(this.document)).filter(([, v]) => v).map(([k]) => ({ malfunction: "next attack malfunctions", crit: "next attack crits", ignoreDualLimit: "no dual wield limit", suppressLoad: "load alerts hidden", suppressClumsy: "clumsy alerts hidden", suppressLevelUp: "level up alert hidden" }[k])).join(", "),
      cashText: money(d.cashLeft),
      loadAlert: (a => a && { ...a, tip: [a.title, ...a.lines.map(l => `• ${l}`)].join("<br>") })(curLoad),
      loadFlags: this.#loadFlags(curLoad, d),
      droppedTip: system.backpackDropped && !sup.suppressLoad ? `Backpack dropped: the ${d.droppedLoad} Load of your Backpack and misc. gear is not counted. Untick Backpack dropped on the Backpack tab when you pick it back up.` : "",
      ...this.#certContext(),
      luckUses: RANGER.luckUses,
      atMaxLevel: system.level >= RANGER.maxLevel,
      canLevelDown: system.level > 1,
      mainSkill: system.level + 1,
      budgets: {
        attrSpent, attrBudget: attributeBudget(system.level),
        skillSpent, skillBudget: skillBudget(system.level, system.attrs.wits)
      },
      unspentText: sup.suppressLevelUp ? "" : unspentPoints({ attrSpent, attrBudget: attributeBudget(system.level), skillSpent, skillBudget: skillBudget(system.level, system.attrs.wits), certUnspent: d.certUnspent, civilUnspent: d.civilUnspent }).map(p => p.text).join(", ")
    });
  }

  /** The ledger shown on the Notes & economy tab. */
  #ledgerContext() {
    const sys = this.document.system, signedMoney = n => (n > 0 ? "+" : "") + moneyText(n);
    return {
      ledger: newestFirst(sys.ledger).map(e => ({ ...e, date: new Date(e.t ?? 0).toLocaleString(), amountText: signedMoney(e.amount), pos: e.amount > 0, neg: e.amount < 0 })),
      spentGroups: spentByGroup(sys.ledger).map(g => ({ group: g.group, amount: moneyText(g.amount) })),
      opening: moneyText(openingBalance(sys.cash, sys.ledger))
    };
  }

  /** Inline edits on inventory rows update the embedded Item directly (those inputs have no form name). */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.querySelectorAll("[data-item-field]").forEach(el => el.addEventListener("change", ev => this.#onItemField(ev)));
    // the Spending History stays open or closed as you left it, even when the sheet redraws
    this.element.querySelector("details.damage-log")?.addEventListener("toggle", ev => { this._logOpen = ev.currentTarget.open; });
    this.element.querySelector("details.overview-weapons")?.addEventListener("toggle", ev => { this._weaponsOpen = ev.currentTarget.open; });
    this.element.querySelector("details.spending")?.addEventListener("toggle", ev => { this._spendingOpen = ev.currentTarget.open; });
  }

  async #onItemField(event) {
    event.stopPropagation();
    const el = event.currentTarget;
    const item = this.document.items.get(el.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    const field = el.dataset.itemField;
    let value;
    if (el.tagName === "SELECT") {
      if (el.value === "") return;
      value = Number(el.value);
      el.value = "";
    } else if (el.type === "checkbox") value = el.checked;
    else if (el.type === "number") {
      value = el.value === "" ? null : Number(el.value);
      if (Number.isNaN(value) || (value === null && field !== "system.max")) value = 0;
      if (["system.qty", "system.current", "system.rounds", "system.capacityMax", "system.condition"].includes(field) && value !== null) value = Math.trunc(value);
      if (field === "system.rounds") {
        const cap = weaponInfo(item).capMax; // loaded rounds can't exceed capacity
        value = Math.max(0, cap != null ? Math.min(value, cap) : value);
      }
    } else value = el.value;

    if (field === "system.dualWield") {
      if (!(await setDualWield(this.document, item, !!value))) this.render(); // refused: put the checkbox back
      return;
    }

    // Condition belongs to the weapon, so its other fire modes follow it. At -3 or lower it is broken and any jam is moot.
    if (field === "system.condition") {
      const g = item.system.profile?.group;
      const upd = { "system.condition": value, ...(value <= -3 ? { "system.jam": "" } : {}) };
      const same = g ? this.document.items.filter(i => i.system.profile?.group === g) : [item];
      return this.document.updateEmbeddedDocuments("Item", same.map(i => ({ _id: i.id, ...upd })));
    }

    // Several fire modes of one weapon share a quantity.
    const group = item.system.profile?.group;
    if (field === "system.qty" && group) {
      const updates = this.document.items.filter(i => i.system.profile?.group === group).map(i => ({ _id: i.id, "system.qty": value }));
      return this.document.updateEmbeddedDocuments("Item", updates);
    }
    return item.update({ [field]: value });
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
    // Powered armor gives advantage on Body checks (the player can still switch it off in the dialog)
    const poweredBody = key === "body" && this.document.system.powered;
    const r = await promptRoll({ title: `${label} check`, base, mode: poweredBody ? "adv" : "normal", hint: poweredBody ? "Powered armor: advantage on Body checks." : "" });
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
    const update = {};
    if (w[role] === key) update[`system.weapons.${role}`] = "";
    else {
      update[`system.weapons.${role}`] = key;
      for (const other of ["main", "secondary", "third"]) if (other !== role && w[other] === key) update[`system.weapons.${other}`] = "";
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

  /** Luck is a simple counter: the arrows nudge it by one, never below 0. */
  static async #onAdjustLuck(event, target) {
    const delta = Number(target.dataset.delta) || 0;
    const luck = this.document.system.luck;
    const next = Math.max(0, luck + delta);
    if (next !== luck) await this.document.update({ "system.luck": next });
  }

  /** The "!" hovers shown while over Encumbered: initiative, speed, abilities, Stealth and Athletics. Null when Load is fine. */
  #loadFlags(alert, d) {
    if (!alert) return null;
    const double = alert.level === "double", who = double ? "Immobilized" : "Over Encumbered";
    return {
      initiative: double ? `${who}: you cannot take actions.` : `${who}: you always go last in initiative.`,
      speed: double ? `${who}: you cannot move (normal speed ${d.baseSpeed}).` : `${who}: speed is halved, round down (normally ${d.baseSpeed}).`,
      abilities: `${who}: checks to do with your body, stealth or reflexes may have disadvantage.`,
      skill: `${who}: this check may have disadvantage.`
    };
  }

  /** Certifications split into combat and civil sections, each with its points. */
  #certContext() {
    const d = this.document.system.derived;
    const rows = this.document.items.filter(i => i.type === "certification").map(i => ({
      id: i.id, name: i.name, tier: i.system.tier, cost: i.system.cost, description: i.system.description,
      requires: i.system.requires, reqLines: requirementLines(i.system.requires), used: i.system.used, hasLimit: !!String(i.system.limit ?? "").trim(),
      costLine: costLine(i.system), action: i.system.action, limit: i.system.limit, section: i.system.section === "civil" ? "civil" : "combat"
    })).sort((a, b) => (a.tier - b.tier) || a.name.localeCompare(b.name));
    return {
      certs: rows.filter(r => r.section === "combat"), civilCerts: rows.filter(r => r.section === "civil"),
      certSections: [
        { key: "combat", title: "Combat certifications", unspent: d.certUnspent, total: this.document.system.certPoints, pointsField: "system.certPoints", rows: rows.filter(r => r.section === "combat") },
        { key: "civil", title: "Civil certifications", wip: true, unspent: d.civilUnspent, total: this.document.system.civilPoints, pointsField: "system.civilPoints", rows: rows.filter(r => r.section === "civil") }
      ],
      anyCertUsed: rows.some(r => r.used)
    };
  }

  static async #onCreateCert(event, target) {
    const civil = target?.dataset?.section === "civil";
    await this.document.createEmbeddedDocuments("Item", [{ name: civil ? "New civil certification" : "New certification", type: "certification", system: { section: civil ? "civil" : "combat", tier: civil ? 0 : 1 } }]);
  }

  static #onOpenCertLibrary(event, target) {
    this._certLibrary ??= new CertLibrary(this.document);
    this._certLibrary.section = target?.dataset?.section === "civil" ? "civil" : "combat";
    this._certLibrary.render({ force: true });
  }

  /** Puts the certification's text in chat so everyone can read it. */
  static async #onShowCert(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.document }),
      content: certCardHtml({ name: item.name, ...item.system }, { actorName: this.document.name })
    });
  }

  static #onCertMenu(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    openItemMenu(target, [
      { label: "Edit text and details…", run: () => item.sheet.render(true) },
      { label: "Show in chat", run: () => RangerSheet.#onShowCert.call(this, event, target) },
      { label: "Remove", run: () => item.delete() }
    ]);
  }

  static async #onToggleCertUsed(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await item.update({ "system.used": !item.system.used });
  }

  /** New day, new combat or new operation: clear every "used" box. */
  static async #onResetCertUses() {
    const updates = this.document.items.filter(i => i.type === "certification" && i.system.used).map(i => ({ _id: i.id, "system.used": false }));
    if (updates.length) await this.document.updateEmbeddedDocuments("Item", updates);
  }

  static #onOpenItem(event, target) {
    this.document.items.get(target.closest("[data-item-id]").dataset.itemId)?.sheet.render(true);
  }

  static async #onRollAttack(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await rollWeaponAttack(this.document, item);
  }

  /** The weapons pinned to the overview (with the other profiles of a multi-profile weapon), as rows. */
  async #overviewWeapons() {
    const items = overviewWeaponItems([...this.document.items]);
    if (!items.length) return [];
    const catalog = await getCatalog();
    const ctx = { ammoClasses: ammoClassesIn(catalog.table("ammo")), items: [...this.document.items], simpleAmmo: option("simpleAmmo", this.document) };
    return items.map(i => gearRow(i, catalog, ctx));
  }

  /** Puts the weapon's stats in chat. */
  /** The "No ammo" alert on a weapon opens the ammo shop with that ammo already searched for. */
  static #onOpenAmmoShop(event, target) {
    const lib = (this._libraries["shop:ammo"] ??= new GearLibrary(this.document, "ammo", { shop: true }));
    lib.initialSearch = target.dataset.ammoClass ?? "";
    lib.render({ force: true });
  }

  /** A hand edit of the health numbers on the sheet goes in the damage log. */
  async _processSubmitData(event, form, submitData, options = {}) {
    return super._processSubmitData(event, form, submitData, { ...options, rangerLog: { kind: "manual" } });
  }

  static async #onShowWeapon(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    const catalog = await getCatalog();
    const row = gearRow(item, catalog, { ammoClasses: ammoClassesIn(catalog.table("ammo")), items: [...this.document.items], simpleAmmo: option("simpleAmmo", this.document) });
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: this.document }), content: weaponCardHtml(row, { actorName: this.document.name }) });
  }

  static async #onDualAttack() { await dualWieldAttack(this.document); }

  static async #onResolveJam(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await resolveJam(this.document, item);
  }

  /** Vehicle buttons: find the vehicle item on the clicked block and run the action on it. */
  static async #onVehicle(fn, event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await fn(this.document, item);
  }

  /** Fit a loose attachment (gear) to a compatible weapon. */
  static async #onFitLoose(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await fitLooseAttachment(this.document, item);
  }

  /** Equipped: wear or take off armor / a shield; its numbers fill the overview. */
  static async #onToggleEquip(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await toggleEquipped(this.document, item);
  }

  /** The ⋮ button: a small menu of the more advanced things you can do with an item. */
  static #onItemMenu(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    const ignored = !!item.system.ignoreLoad;
    openItemMenu(target, [
      { label: "Edit profile…", run: () => editProfile(item) },
      ...(isBlastPoncho(item) ? [{ label: item.system.spent ? "Repair (clear Spent)" : "Mark as spent", run: () => item.update({ "system.spent": !item.system.spent }) }] : []),
      ...(["armor", "gear", "mt"].includes(item.type) ? [{ label: "Advanced modifiers…", run: () => editModifiers(item) }] : []),
      ...(item.type === "weapon" ? [{ label: "Show in chat", run: () => RangerSheet.#onShowWeapon.call(this, event, target) }] : []),
      { label: "Sell…", run: () => sellItem(this.document, item) },
      ...(item.type === "weapon" && item.system.attachments?.length ? [{ label: "Sell attachments…", run: () => sellAttachments(this.document, item) }] : []),
      { label: ignored ? "Count toward Load" : "Ignore Load", run: () => item.update({ "system.ignoreLoad": !ignored }) },
      { label: item.system.note ? "Edit note…" : "Add note…", run: async () => { const t = await promptNote(item.name, item.system.note); if (t !== null) await item.update({ "system.note": t }); } },
      { label: item.system.profile ? "Remove weapon and all profiles…" : "Remove…", run: () => RangerSheet.#onDeleteGear.call(this, event, target) }
    ]);
  }

  static async #onClearComplication(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await clearComplication(this.document, item, target.dataset.key);
  }

  static async #onMarkRepaired(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await markRepaired(this.document, item);
  }

  static async #onOpenDebug() {
    const isGM = game.user.isGM;
    const r = await promptDebug(debugOf(this.document), {
      options: optionsOf(this.document), isGM, name: this.document.name,
      logCount: (this.document.getFlag("ranger", "damageLog") ?? []).length
    });
    if (!r) return;
    if (r.purge) {
      const all = r.purge === "all";
      const sure = await foundry.applications.api.DialogV2.confirm({
        window: { title: all ? "Purge all damage logs" : "Purge damage log" },
        content: `<p>${all ? "Delete the damage log of every character?" : `Delete the damage log of ${this.document.name}?`} This cannot be undone.</p>`, rejectClose: false
      });
      if (sure) await purgeDamageLogs(all ? "all" : this.document);
      return;
    }
    await this.document.setFlag("ranger", "debug", r.save);
    await this.document.setFlag("ranger", "options", r.options); // optional rules: this character only
  }

  static async #onReload(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await reloadWeapon(this.document, item);
  }

  static async #onTakeDamage() { await takeDamage(this.document); }
  static async #onEndure() { await endureOrCollapse(this.document); }
  static async #onCling() { await clingToLife(this.document); }

  static async #onUnload(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await unloadWeapon(this.document, item);
  }

  static async #onCancelReload(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (item) await cancelReload(item);
  }

  static #onToggleStats() {
    this._showStats = !this._showStats;
    this.render();
  }

  static #onOpenLibrary(event, target) {
    const kind = target.dataset.kind;
    const lib = (this._libraries[kind] ??= new GearLibrary(this.document, kind));
    if (target.dataset.table) lib.tableKey = target.dataset.table; // the Shields section opens on the shields list
    lib.render({ force: true });
  }

  /** The same catalog as the library, but items are bought: the price is asked and charged to the ledger. */
  static #onOpenShop(event, target) {
    const kind = target.dataset.kind;
    const lib = (this._libraries[`shop:${kind}`] ??= new GearLibrary(this.document, kind, { shop: true }));
    if (target.dataset.table) lib.tableKey = target.dataset.table;
    lib.render({ force: true });
  }

  static async #onCash() { await adjustCash(this.document); }

  static async #onDeleteEntry(event, target) { await deleteEntry(this.document, target.dataset.id); }

  static #onOpenAttachments(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    const item = this.document.items.get(id);
    if (item) (this._attachmentPickers[id] ??= new AttachmentPicker(this.document, item)).render({ force: true });
  }

  static async #onAddCustom(event, target) {
    const type = target.dataset.type;
    const name = type === "ammo" ? "New ammo" : type === "vehicle" ? "New vehicle" : "New item";
    const extra = type === "vehicle" ? { speed: 30, armorRating: 0, chunks: splitChunks(30) } : {};
    await this.document.createEmbeddedDocuments("Item", [{ name, type, system: { qty: 1, ...extra } }]);
  }

  /** Removes an item; for a weapon with several profiles, removes all of them. */
  static async #onDeleteGear(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]").dataset.itemId);
    if (!item) return;
    const group = item.system.profile?.group;
    const ids = group ? this.document.items.filter(i => i.system.profile?.group === group).map(i => i.id) : [item.id];
    await deleteWithRefund(this.document, ids.map(id => this.document.items.get(id)).filter(Boolean));
  }

  static async #onDeleteItem(event, target) {
    await this.document.items.get(target.closest("[data-item-id]").dataset.itemId)?.delete();
  }
}
