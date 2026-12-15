import { parseCapacity } from "../gear/weapon.mjs";
import { splitChunks } from "../vehicles.mjs";

const { NumberField, StringField, BooleanField, ObjectField, ArrayField } = foundry.data.fields;
const num = (initial = 0, extra = {}) => new NumberField({ required: true, nullable: false, initial, ...extra });
const str = (initial = "") => new StringField({ initial });

/**
 * One model for weapons, ammo, armor, shields, gear and MTs. Catalog stats are kept as-is in `stats`
 * (the same field names the web app uses), so the rules code can be shared later.
 */
export class GearItemData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: str(), note: str(),
      ref: str(), table: str(), tableKey: str(),
      load: num(0), cost: num(0),
      rarity: new NumberField({ required: false, nullable: true, initial: null }),
      qty: num(1, { integer: true, min: 0 }),
      /** What was paid when it was bought from the shop: { amount, t }. Deleting it soon after offers a refund. */
      paid: new ObjectField({ required: false, nullable: true, initial: null }),
      /** Stat changes while equipped: { initiative, speed, evasion, ... } (see modifiers.mjs). Set from "Advanced modifiers". */
      modifiers: new ObjectField({ initial: {} }),
      /** "backpack" or "frame": only one equipped item per slot. */
      modSlot: str(),
      /** Load counts as 0 while it is equipped (the Support Frame). */
      zeroLoadEquipped: new BooleanField({ initial: false }),
      /** A weapon pinned to the top of the Overview tab. */
      onOverview: new BooleanField({ initial: false }),
      /** Left out of the character's Load (set from the ⋮ menu). */
      ignoreLoad: new BooleanField({ initial: false }),
      /** The skill modifier an NPC adds when attacking with this weapon (NPCs have no weapon skills). */
      npcHit: num(0, { integer: true }),
      stats: new ObjectField({ initial: {} }),
      /** Set when a weapon has several fire modes: { group, index, count }. */
      profile: new ObjectField({ required: false, nullable: true, initial: null }),
      /** Fitted attachments: [{ uid, ref, name, section, stats }]. Shared by all profiles of a weapon. */
      attachments: new ArrayField(new ObjectField(), { initial: [] }),
      // weapons: rounds currently loaded, capacity override (custom weapons), upkeep
      rounds: num(0, { integer: true, min: 0 }),
      capacityMax: new NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
      condition: num(0, { integer: true }),
      broken: new BooleanField({ initial: false }),
      /** A malfunction waiting to be cleared: "minor" (Half Action) or "major" (Full Action), or "" for none. */
      jam: str(),
      /** A superheavy weapon set up on a mount or emplacement. */
      mounted: new BooleanField({ initial: false }),
      /** Armor or a shield being worn: its numbers fill in the character's Armor HP, Shield HP, Armor rating, Resist and Suit. */
      equipped: new BooleanField({ initial: false }),
      /** Single use items (the Blast Poncho) once used up; repaired from the ⋮ menu. */
      spent: new BooleanField({ initial: false }),
      /** HP left on armor/shield while it is not equipped, so swapping back does not repair it. */
      hpLeft: new NumberField({ required: false, nullable: true, integer: true, initial: null }),
      /** Simple Ammo: a special ammo type bought once, usable forever (the stack is never used up). */
      unlimited: new BooleanField({ initial: false }),
      /** Ablative uses left while not worn. */
      usesLeft: new NumberField({ required: false, nullable: true, integer: true, initial: null }),
      /** Downtime upgrade: negates one malfunction, then wears off. */
      wellMaintained: new BooleanField({ initial: false }),
      /** Weapon is held in a hand for dual wielding (at most two at a time). */
      dualWield: new BooleanField({ initial: false }),
      /** Reload actions already spent on a Long Reload weapon. */
      reloadProgress: num(0, { integer: true, min: 0 }),
      /** The ammo type in the weapon: { name, stats } snapshot of the stack it came from. Null means the weapon's own standard ammo. */
      loadedAmmo: new ObjectField({ required: false, nullable: true, initial: null }),
      // ammo stacks
      container: str("Loose"),
      perRound: num(0.05, { min: 0 }),
      current: num(0, { integer: true, min: 0 }),
      max: new NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
      loaded: new BooleanField({ initial: false })
    };
  }

  /** Weapons added before rounds were tracked start fully loaded. */
  static migrateData(source) {
    if (source.rounds === undefined && source.stats?.Capacity !== undefined) {
      const cap = parseCapacity(source.stats.Capacity);
      if (cap) source.rounds = cap.max;
    }
    return super.migrateData(source);
  }
}

/**
 * A certification (see certs.mjs). `limit` is text such as "Once per Day"; `used` is the box for it.
 * `section` is "combat" (spends Certification points) or "civil" (spends Civil points).
 */
export class CertificationData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: str(), cost: num(1, { integer: true, min: 0 }),
      tier: num(0, { integer: true, min: 0, max: 3 }), section: str("combat"),
      action: str(), limit: str(), requires: str(), ref: str(),
      used: new BooleanField({ initial: false })
    };
  }

  /** Certifications used to have a numeric limit; it is now text. */
  static migrateData(source) {
    if (typeof source.limit === "number") source.limit = "";
    return super.migrateData(source);
  }
}

/** A vehicle: gear plus speed, armor rating and its Armor HP split into Light / Medium / Severe chunks. */
export class VehicleItemData extends GearItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      speed: num(0, { integer: true, min: 0 }),
      armorRating: num(0, { integer: true, min: 0 }),
      tags: str(), weapons: str(),
      /** { light, medium, severe }, each { value, max } */
      chunks: new ObjectField({ initial: splitChunks(30) }),
      /** Complications still on the vehicle (see vehicles.mjs): smoking, tire10, steering, leaking, disabled, destroyed... */
      complications: new ArrayField(new StringField(), { initial: [] })
    };
  }
}
