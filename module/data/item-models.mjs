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
      bought: new BooleanField({ initial: true }),
      stats: new ObjectField({ initial: {} }),
      /** Set when a weapon has several fire modes: { group, index, count }. */
      profile: new ObjectField({ required: false, nullable: true, initial: null }),
      /** Reserved for weapon attachments (next slice). */
      attachments: new ArrayField(new ObjectField(), { initial: [] }),
      // ammo stacks
      container: str("Loose"),
      perRound: num(0.05, { min: 0 }),
      current: num(0, { integer: true, min: 0 }),
      max: new NumberField({ required: false, nullable: true, integer: true, min: 0, initial: null }),
      loaded: new BooleanField({ initial: false })
    };
  }
}

export class CertificationData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { description: str(), cost: num(1, { integer: true, min: 0 }), limit: num(1, { integer: true, min: 0 }) };
  }
}
