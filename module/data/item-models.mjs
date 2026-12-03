const { NumberField, StringField } = foundry.data.fields;
const num = (initial = 0, extra = {}) => new NumberField({ required: true, nullable: false, initial, ...extra });
const str = (initial = "") => new StringField({ initial });

/** Shared base for carried gear (ammo, attachments, MTs, misc gear). */
export class GearData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: str(),
      load: num(0), cost: num(0), rarity: num(0), qty: num(1, { integer: true, min: 0 }),
      tags: str()
    };
  }
}

export class WeaponData extends GearData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      ammo: str(), auto: num(1, { integer: true }), capacity: str(),
      accuracy: num(0, { integer: true }), recoil: num(0, { integer: true }), range: str(),
      damage: str("1d6"), penetration: num(0, { integer: true }), condition: num(0, { integer: true }),
      skill: str("pistols")
    };
  }
}

export class ArmorData extends GearData {
  static defineSchema() {
    return { ...super.defineSchema(), armorRating: num(0, { integer: true }), armorHealth: num(0, { integer: true }) };
  }
}

export class ShieldData extends GearData {
  static defineSchema() {
    return { ...super.defineSchema(), shieldHealth: num(0, { integer: true }) };
  }
}

export class CertificationData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { description: str(), cost: num(1, { integer: true, min: 0 }), limit: num(1, { integer: true, min: 0 }) };
  }
}
