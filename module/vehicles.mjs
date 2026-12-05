/**
 * Vehicle rules from the Vehicles chapter, as pure functions.
 *
 * A vehicle's Armor HP is split into three chunks: Light, Medium and Severe. Damage takes them in that order
 * and overflows onto the next. Each chunk that reaches 0 means a roll on that chunk's Complications table.
 * Penetration is added to all damage dealt, and Reinforced vehicles take nothing from hits that don't penetrate.
 */

export const TIERS = ["light", "medium", "severe"];
export const TIER_LABEL = { light: "Light", medium: "Medium", severe: "Severe" };

/** A complication: `keep` is what stays on the vehicle, `text` is what the table says. */
export const COMPLICATIONS = {
  smoking: { label: "Smoking", keep: true, text: "Smoking: -2 on Operate Vehicle checks requiring vision until repaired." },
  crew: { label: "Crew damage", keep: false, text: "Crew Damage: all characters within the vehicle take 1d10 damage, pen 0." },
  tire10: { label: "Popped tire/tread (-10 speed)", keep: true, text: "Popped Tire/Tread Damage: -10 to speed until repaired.", speed: -10 },
  none: { label: "No complication", keep: false, text: "No complication." },
  disabled: { label: "Disabled", keep: true, text: "Vehicle Disabled." },
  steering: { label: "Steering damage", keep: true, text: "Steering Damage: disadvantage on Operate Vehicle checks until repaired." },
  leaking: { label: "Leaking", keep: true, text: "Leaking: the vehicle becomes Disabled in 5 minutes. Can be prevented if repaired before then." },
  tire20: { label: "Popped tires/treads (-20 speed)", keep: true, text: "Popped Tires/Tread Damage: -20 speed until repaired.", speed: -20 },
  explosion: { label: "Explosion", keep: true, also: ["destroyed", "disabled"], text: "Explosion: all characters within, or within range 4 of, the vehicle take 4d8 explosive damage. The vehicle is destroyed." },
  fire: { label: "Destroyed, on fire", keep: true, also: ["destroyed", "disabled"], text: "Vehicle Destroyed + Fire: all characters must make a DC 14 Agility check or be set on fire, taking 1d6 flame damage every turn. The check may be re-attempted as a half action, or with advantage as a full action." },
  destroyed: { label: "Destroyed", keep: true, also: ["disabled"], text: "Vehicle Destroyed." }
};

/** d4 -> complication key for each chunk. */
export const TABLES = {
  light: { 1: "smoking", 2: "crew", 3: "tire10", 4: "none" },
  medium: { 1: "disabled", 2: "steering", 3: "leaking", 4: "tire20" },
  severe: { 1: "explosion", 2: "fire", 3: "destroyed", 4: "disabled" }
};

export const complicationFor = (tier, d4) => TABLES[tier][Math.min(4, Math.max(1, Math.trunc(d4) || 1))];

/** The keys that stay on the vehicle for a table result (the result itself, plus anything it implies). */
export function keptKeys(key) {
  const c = COMPLICATIONS[key];
  return c?.keep ? [key, ...(c.also ?? [])] : [];
}

/** Split total Armor HP into three chunks (any remainder goes to the first chunks). */
export function splitChunks(total) {
  const t = Math.max(0, Math.trunc(Number(total)) || 0), base = Math.floor(t / 3), extra = t % 3;
  return Object.fromEntries(TIERS.map((k, i) => { const m = base + (i < extra ? 1 : 0); return [k, { value: m, max: m }]; }));
}

export const reinforcedOf = tags => /(^|[,\n])\s*reinforced\b/i.test(String(tags ?? ""));

/** Speed after popped tires and treads. Disabled or destroyed vehicles can't move under their own power. */
export function effectiveSpeed(v) {
  const keys = new Set(v.complications ?? []);
  const base = Math.max(0, Math.trunc(Number(v.speed)) || 0);
  if (keys.has("disabled") || keys.has("destroyed")) return 0;
  const pen = (keys.has("tire10") ? 10 : 0) + (keys.has("tire20") ? 20 : 0);
  return Math.max(0, base - pen);
}

export const isDisabled = v => (v.complications ?? []).some(k => k === "disabled" || k === "destroyed");
export const isDestroyed = v => (v.complications ?? []).includes("destroyed");

/** Standard repair price: $300 for every 10 points of Armor HP restored. */
export const repairCost = v => Math.ceil(missingHp(v) / 10) * 300;
export const missingHp = v => TIERS.reduce((n, k) => n + Math.max(0, (v.chunks[k].max ?? 0) - Math.max(0, v.chunks[k].value ?? 0)), 0);

/**
 * Apply hits to a vehicle without changing it. `hits` = [{ damage, pen }], `opts` = { antiArmor, reinforced, rating }.
 * `d4` returns the next 1d4 each time it is called. Returns the new chunks, complications and a log.
 */
export function planVehicleDamage(vehicle, hits, { antiArmor = false } = {}, d4) {
  const chunks = Object.fromEntries(TIERS.map(k => [k, { ...vehicle.chunks[k] }]));
  const complications = [...(vehicle.complications ?? [])];
  const reinforced = !!vehicle.reinforced, rating = Math.max(0, Math.trunc(Number(vehicle.armorRating)) || 0);
  const out = { chunks, complications, hits: [], events: [], total: 0 };
  const addKeys = key => { for (const k of keptKeys(key)) if (!complications.includes(k)) complications.push(k); };

  hits.forEach((h, i) => {
    const dmg = Math.max(0, Math.trunc(Number(h.damage)) || 0), pen = Math.max(0, Math.trunc(Number(h.pen)) || 0);
    const rec = { n: i + 1, damage: dmg, pen, dealt: 0, steps: [], broke: [] };
    out.hits.push(rec);
    if (reinforced && pen <= rating) { rec.steps.push(`Reinforced: Pen ${pen} does not beat Armor Rating ${rating}, so no damage.`); return; }
    const base = antiArmor ? dmg * 2 : dmg;
    let left = base + pen;
    rec.dealt = left;
    rec.steps.push(`${dmg}${antiArmor ? " x2 (Anti-Armor)" : ""} + Pen ${pen} = ${left} to the vehicle.`);
    for (const tier of TIERS) {
      if (left <= 0) break;
      const c = chunks[tier];
      if (c.value <= 0) continue;
      const take = Math.min(left, c.value);
      c.value -= take; left -= take;
      rec.steps.push(`${TIER_LABEL[tier]} chunk takes ${take}${c.value === 0 ? " and is gone" : ""}.`);
      if (c.value === 0) rec.broke.push(tier);
    }
    if (left > 0) rec.steps.push(`${left} more damage has nowhere left to go.`);
    out.total += rec.dealt - Math.max(0, left);

    for (const tier of rec.broke) {
      const roll = d4();
      const key = complicationFor(tier, roll);
      addKeys(key);
      out.events.push({ n: rec.n, tier, roll, key });
    }
    if (rec.broke.length > 1) {
      if (!complications.includes("disabled") && !complications.includes("destroyed")) complications.push("disabled");
      const roll = d4(), key = complicationFor("medium", roll);
      addKeys(key);
      out.events.push({ n: rec.n, tier: "medium", roll, key, extra: true });
    }
  });
  // all three chunks gone is the end of the vehicle
  if (TIERS.every(k => chunks[k].value <= 0) && !complications.includes("destroyed")) {
    complications.push("destroyed");
    if (!complications.includes("disabled")) complications.push("disabled");
  }
  return out;
}

/** Field repair: two hours and a DC 10 Engineering check fixes Light damage and Light complications. */
export function fieldRepair(vehicle) {
  const chunks = Object.fromEntries(TIERS.map(k => [k, { ...vehicle.chunks[k] }]));
  chunks.light.value = chunks.light.max;
  const complications = (vehicle.complications ?? []).filter(k => !["smoking", "tire10"].includes(k));
  return { chunks, complications };
}

/** Facility repair: everything back to full for the standard price. Destroyed vehicles can't be repaired. */
export function facilityRepair(vehicle) {
  if (isDestroyed(vehicle)) return null;
  const chunks = Object.fromEntries(TIERS.map(k => [k, { ...vehicle.chunks[k], value: vehicle.chunks[k].max }]));
  return { chunks, complications: [], cost: repairCost(vehicle) };
}
