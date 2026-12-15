const { SchemaField, NumberField, StringField, BooleanField, ArrayField, ObjectField } = foundry.data.fields;
const int = (initial = 0, extra = {}) => new NumberField({ required: true, nullable: false, integer: true, initial, ...extra });

/**
 * An NPC: a light stat block. Unlike a Ranger, nothing here is derived from attributes (the rules say NPCs set their own
 * health, movement and initiative). Its health pools use the same names as a Ranger's so the damage engine treats both alike.
 *
 * Gear lives in `loadouts`: named sets, each with attacks and the armor and shield numbers that come with them.
 * `activeLoadout` is the one in use.
 */
export class RangerNpcData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      evasion: int(10),
      initiative: int(5),
      move: int(6, { min: 0 }),
      advance: int(3, { min: 0 }),
      attrs: new SchemaField({ agi: int(), body: int(), ego: int(), wits: int() }),
      behavior: new StringField({ initial: "" }),
      luck: int(0, { min: 0 }),
      /** Elites get a second turn at half their initiative and advantage on saves to their two highest attributes. */
      elite: new BooleanField({ initial: false }),
      variants: new StringField({ initial: "" }),
      suit: new BooleanField({ initial: false }),
      /** Reloading just refills the weapon: no ammo stacks to track. On by default; turn it off to use the NPC's ammo items. */
      infiniteAmmo: new BooleanField({ initial: true }),
      health: new SchemaField({
        hp: new SchemaField({ value: int(10), max: int(10, { min: 0 }) }),
        hpResist: int(0, { min: 0 }),
        armorHp: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }),
        armorRating: int(0),
        resist: int(0),
        deflect: int(0, { min: 0 }),
        shieldHp: new SchemaField({ value: int(0), max: int(0, { min: 0 }), mitigation: int(0, { min: 0 }) }),
        ablative: new SchemaField({ value: int(0), max: int(0, { min: 0 }) }),
        shieldAblative: new SchemaField({ value: int(0), max: int(0, { min: 0 }) })
      }),
      special: new ArrayField(new ObjectField(), { initial: [] }),
      humanoid: new BooleanField({ initial: false }),
      loadouts: new ArrayField(new ObjectField(), { initial: [] }),
      activeLoadout: new StringField({ initial: "" }),
      loot: new StringField({ initial: "" }),
      notes: new StringField({ initial: "" })
    };
  }
}
