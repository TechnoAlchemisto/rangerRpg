import { RANGER } from "../config.mjs";
import { option } from "../options.mjs";
import { deriveStats, weaponSkillValue, crossTrainingNote, crossTrainingLevel, loadMovement } from "../rules.mjs";
import { modifierTotals, certModifierTotals, hasCertNamed } from "../modifiers.mjs";
import { attachmentTotals } from "../attachments.mjs";
import { weaponCount } from "../gear/weapon.mjs";

const { SchemaField, NumberField, StringField, BooleanField } = foundry.data.fields;
const int = (initial = 0, extra = {}) => new NumberField({ required: true, nullable: false, integer: true, initial, ...extra });

export class RangerActorData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const attrs = {}, skills = {}, bonus = {};
    for (const k of Object.keys(RANGER.attributes)) attrs[k] = int();
    for (const k of [...Object.keys(RANGER.skills), ...Object.keys(RANGER.weaponSkills)]) skills[k] = int();
    for (const k of Object.keys(RANGER.bonusStats)) bonus[k] = int();
    return {
      level: int(1, { min: 1, max: RANGER.maxLevel }),
      /** Cash on hand. It only changes through the ledger (the Cash button, the shop, selling). */
      cash: new foundry.data.fields.NumberField({ required: true, nullable: false, initial: 2000 }),
      ledger: new foundry.data.fields.ArrayField(new foundry.data.fields.ObjectField(), { initial: [] }),
      extraLoad: int(0),
      /** Wearing powered armor (the Powered tag): see rules.mjs, weapon.mjs and attack.mjs. */
      powered: new BooleanField({ initial: false }),
      /** Wearing Suit armor (the Suit tag): flame and explosives no longer bypass armor, and melee Pen gets no Body bonus against it. */
      suit: new BooleanField({ initial: false }),
      luck: int(3, { min: 0 }),
      /** In Critical Condition (HP at 0 or below and chose to collapse). Cleared when HP is brought back above 0. */
      critical: new BooleanField({ initial: false }),
      /** +1 to the next Cling to Life, from keeping it together on a 20 or more. */
      critBonus: int(0, { min: 0 }),
      /** Died: ran out of Wounds. */
      dead: new BooleanField({ initial: false }),
      /** Backpack set down (a half action): the Load penalties are ignored while this is ticked. */
      backpackDropped: new BooleanField({ initial: false }),
      /** Simple Load: the manual "Overweight" toggle. */
      overweight: new BooleanField({ initial: false }),
      certPoints: int(3, { min: 0 }),
      /** Civil certification points: one every 3 levels (see rules.mjs). */
      civilPoints: int(0, { min: 0 }),
      attrs: new SchemaField(attrs),
      skills: new SchemaField(skills),
      bonus: new SchemaField(bonus),
      health: new SchemaField({
        wounds: int(0, { min: 0 }),
        hp: new SchemaField({ value: int(10) }),
        armorHp: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }),
        shieldHp: new SchemaField({ value: int(0), max: int(0, { min: 0 }), mitigation: int(0, { min: 0 }) }),
        /** Ablative plating (Ablative X armor): uses left / total. Only shown while such armor is worn. */
        ablative: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }),
        shieldAblative: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }), // a shield with the Ablative tag
        armorRating: int(0),
        resist: int(0),
        deflect: int(0, { min: 0 })
      }),
      weapons: new SchemaField({
        main: new StringField({ initial: "" }),
        secondary: new StringField({ initial: "" }),
        third: new StringField({ initial: "" }), // Cross Training II
        manual: new BooleanField({ initial: false })
      }),
      bio: new SchemaField({
        origin: new StringField({ initial: "" }),
        languages: new StringField({ initial: "English" }),
        notes: new StringField({ initial: "" })
      })
    };
  }

  /** Armor HP and Shield HP used to be plain numbers; convert them to value/max. */
  static migrateData(source) {
    const h = source.health;
    if (h) for (const k of ["armorHp", "shieldHp"]) {
      if (typeof h[k] === "number") h[k] = { value: h[k], max: h[k] };
    }
    return super.migrateData(source);
  }

  prepareDerivedData() {
    const items = this.parent?.items ?? [];
    const mods = modifierTotals(items); // equipped gear and armor that change stats
    const certMods = certModifierTotals(items); // certifications that are flat bonuses (Pack Mule, Lightning Reflexes...)
    const bonus = { ...this.bonus };
    for (const t of [mods.totals, certMods.totals]) for (const [k, v] of Object.entries(t)) bonus[k] = (bonus[k] ?? 0) + v;
    const meleeExpert = hasCertNamed(items, "Melee Expert");
    const d = deriveStats({ attrs: this.attrs, level: this.level, powered: this.powered, bonus, meleeExpert });
    d.meleeExpert = meleeExpert;
    d.exoticCrit = hasCertNamed(items, "Exotic Deadliness") ? 1 : 0; // +1 crit range with exotic weapons
    d.modSources = { ...mods.sources };
    for (const [k, list] of Object.entries(certMods.sources)) d.modSources[k] = [...(d.modSources[k] ?? []), ...list];
    this.health.hp.max = d.maxHP; // lets token bars read value/max

    let gearLoad = 0, ammoLoad = 0, certSpent = 0, civilSpent = 0, droppedLoad = 0;
    for (const item of this.parent?.items ?? []) {
      const s = item.system;
      if (item.type === "certification") { if (s.section === "civil") civilSpent += s.cost ?? 0; else certSpent += s.cost ?? 0; }
      else if (s.ignoreLoad) continue; // flagged to not count toward Load
      else if (item.type === "ammo") {
        ammoLoad += (s.perRound ?? 0) * (s.current ?? 0);
      } else {
        const qty = item.type === "weapon" ? weaponCount(item) : ["armor", "shield"].includes(item.type) ? 1 : (s.qty ?? 1);
        if (s.equipped && s.zeroLoadEquipped) { /* worn: weighs nothing */ }
        else if (this.backpackDropped && (item.type === "gear" || item.type === "mt")) droppedLoad += qty * (s.load ?? 0); // set down with the backpack
        else gearLoad += qty * (s.load ?? 0);
        if (item.type === "weapon") gearLoad += attachmentTotals(s).load;
      }
    }
    d.gearLoad = gearLoad;
    d.droppedLoad = droppedLoad;
    d.ammoLoad = option("simpleAmmo", this.parent) ? 0 : Math.trunc(Math.round(ammoLoad * 1e6) / 1e6); // rounded down, like the web app. Simple Ammo: ammo has no weight
    d.load = this.extraLoad + gearLoad + d.ammoLoad;
    // Simple Load: the real total is not tracked; the Overweight toggle stands in for being over the max
    d.simpleLoad = option("simpleLoad", this.parent);
    d.effectiveLoad = d.simpleLoad ? (this.overweight ? d.maxLoad + 1 : 0) : d.load;
    d.overloaded = d.effectiveLoad > d.maxLoad;
    d.baseSpeed = d.speed; // before the Load penalty
    Object.assign(d, loadMovement(d.effectiveLoad, d.maxLoad, d.speed, bonus.advance));
    d.cashLeft = Math.round(this.cash * 100) / 100;
    d.certSpent = certSpent;
    d.certUnspent = this.certPoints - certSpent;
    d.civilSpent = civilSpent;
    d.civilUnspent = this.civilPoints - civilSpent;

    d.crossTraining = crossTrainingLevel([...(this.parent?.items ?? [])].filter(i => i.type === "certification").map(i => i.name));
    d.weaponSkills = {}; d.weaponNotes = {};
    for (const k of Object.keys(RANGER.weaponSkills)) { d.weaponSkills[k] = weaponSkillValue(this, k, d.crossTraining); d.weaponNotes[k] = crossTrainingNote(this, k, d.crossTraining); }
    this.derived = d;
  }
}
