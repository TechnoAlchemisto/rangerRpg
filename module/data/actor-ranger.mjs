import { RANGER } from "../config.mjs";
import { deriveStats, weaponSkillValue } from "../rules.mjs";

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
      cash: int(2000),
      extraLoad: int(0),
      luck: int(3, { min: 0 }),
      certPoints: int(3, { min: 0 }),
      attrs: new SchemaField(attrs),
      skills: new SchemaField(skills),
      bonus: new SchemaField(bonus),
      health: new SchemaField({
        wounds: int(0, { min: 0 }),
        hp: new SchemaField({ value: int(10) }),
        armorHp: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }),
        shieldHp: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }),
        armorRating: int(0),
        resist: int(0)
      }),
      weapons: new SchemaField({
        main: new StringField({ initial: "" }),
        secondary: new StringField({ initial: "" }),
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
    const d = deriveStats(this);
    this.health.hp.max = d.maxHP; // lets token bars read value/max

    let itemLoad = 0, certSpent = 0;
    for (const item of this.parent?.items ?? []) {
      if (item.type === "certification") certSpent += item.system.cost ?? 0;
      else itemLoad += (item.system.qty ?? 1) * (item.system.load ?? 0);
    }
    d.load = this.extraLoad + itemLoad;
    d.overloaded = d.load > d.maxLoad;
    d.certSpent = certSpent;
    d.certUnspent = this.certPoints - certSpent;

    d.weaponSkills = {};
    for (const k of Object.keys(RANGER.weaponSkills)) d.weaponSkills[k] = weaponSkillValue(this, k);
    this.derived = d;
  }
}
