import { splitChunks } from "../vehicles.mjs";

const { NumberField, StringField, ObjectField, ArrayField } = foundry.data.fields;
const num = (initial = 0, extra = {}) => new NumberField({ required: true, nullable: false, initial, ...extra });
const str = (initial = "") => new StringField({ required: true, blank: true, initial });

/** A standalone vehicle: the same numbers as a vehicle item on a character (speed, armor rating, chunked Armor HP, complications). */
export class RangerVehicleData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      speed: num(30, { integer: true, min: 0 }),
      armorRating: num(0, { integer: true, min: 0 }),
      tags: str(), weapons: str(), description: str(), note: str(),
      cost: num(0, { min: 0 }), rarity: num(0, { integer: true, min: 0 }),
      /** { light, medium, severe }, each { value, max } */
      chunks: new ObjectField({ initial: splitChunks(30) }),
      /** Complications still on the vehicle (see vehicles.mjs). */
      complications: new ArrayField(new StringField(), { initial: [] })
    };
  }
}

/** A catalog vehicle's numbers, as the fields of a vehicle actor. */
export function vehicleSystemFromCatalog(item) {
  const f = item.fields ?? {}, w = String(f.Weapons ?? "").trim();
  return {
    speed: Number(f.Speed) || 0, armorRating: Number(f["Armor Rating"]) || 0, tags: String(f.Tags ?? ""), weapons: w === "-" ? "" : w,
    description: String(f.Description ?? ""), cost: Number(item.cost) || 0, rarity: Number(item.rarity) || 0,
    chunks: splitChunks(f.ArmorHP), complications: []
  };
}
