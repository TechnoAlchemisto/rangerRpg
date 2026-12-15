/**
 * Damage resolution from the Combat Actions doc ("Taking and Dealing Damage"), as pure functions.
 * A creature is { name, shield:{value,max,mitigation}, armor:{value,max,rating,resist}, hp:{value,max,resist}, defeated }.
 *
 * Order for each hit: Shield -> Armor -> HP.
 *  - Melee ignores shields. Shield Mitigation reduces damage to the shield.
 *  - A hit that damaged a shield cannot penetrate.
 *  - Penetration beyond Armor Rating goes to HP, capped at the rolled damage. Armor with 0 HP does nothing.
 *  - Armor Resist reduces damage to armor when the hit did not penetrate.
 *  - Anti-Personnel doubles damage to health, Anti-Armor doubles damage to armor, Flame and crit "ignore armor" skip armor.
 *  - Disrupting doubles damage to the shield (after mitigation).
 *  - Explosive: what gets past the shield hits armor AND HP in full. Penetration is worked out as normal.
 *  - Suit armor: Flame and Explosive no longer bypass it unless the hit penetrates, and melee Pen gets no bonus from Body against it.
 *  - Rupture adds direct HP damage when the hit penetrated or the target is unarmored (capped at the rolled damage).
 *  - HP Resist (an assumption, see README): flat reduction to the HP damage of each hit.
 */

/** Blank, negative or non-numeric entries count as 0. */
export const num = v => {
  const x = Math.trunc(Number(v));
  return Number.isFinite(x) && x > 0 ? x : 0;
};

/** Fill in any missing numbers with 0 so partially filled creatures work. */
export function normalizeCreature(c = {}) {
  const pool = (p = {}, extra = []) => ({ value: num(p.value), max: Math.max(num(p.max), num(p.value)), ...Object.fromEntries(extra.map(k => [k, num(p[k])])) });
  return {
    id: c.id, name: c.name ?? "", defeated: !!c.defeated,
    shield: { ...pool(c.shield, ["mitigation"]), ablative: pool(c.shield?.ablative) },
    armor: { ...pool(c.armor, ["rating", "resist", "deflect"]), suit: !!c.armor?.suit, blastPoncho: !!c.armor?.blastPoncho, ablative: pool(c.armor?.ablative) },
    hp: { value: Math.trunc(Number(c.hp?.value)) || 0, max: Math.max(num(c.hp?.max), num(c.hp?.value)), resist: num(c.hp?.resist) }
  };
}

/** Apply one hit. `shot` = { n, damage, pen, ignoreArmor }, `w` = weapon flags. Mutates and returns the creature plus a report. */
export function resolveHit(t, shot, w = {}) {
  const D = num(shot.damage);
  const r = { n: shot.n, damage: D, pen: num(shot.pen), shield: 0, shieldAblative: 0, armor: 0, ablative: 0, hp: 0, penDamage: 0, rupture: 0, penetrated: false, steps: [] };
  const log = s => r.steps.push(s);
  if (!D) { log("No damage rolled."); return r; }

  const shieldUp = !w.melee && (t.shield.value > 0 || t.shield.ablative.value > 0);
  const armorUp = t.armor.value > 0 || t.armor.ablative.value > 0; // ablative plating still counts as armor

  if (w.shallow && (shieldUp || armorUp)) {
    log("Shallow: it can't damage shields or armor, so nothing happens.");
    return r;
  }

  // 1. Shield
  let remaining = D, shieldHit = false;
  if (shieldUp) {
    shieldHit = true;
    const reduced = Math.max(0, D - t.shield.mitigation);
    const mult = w.disrupting ? 2 : 1;
    const dealt = reduced * mult;
    if (t.shield.ablative.value > 0) {
      // Ablative shield "chunks": the shield's ablative takes the hit before its health, one use, or two if the damage is over 12
      const uses = dealt > 0 ? Math.min(t.shield.ablative.value, dealt > 12 ? 2 : 1) : 0;
      t.shield.ablative.value -= uses; r.shieldAblative = uses; remaining = 0;
      log(uses ? `Ablative shield takes the hit (${uses} use${uses === 1 ? "" : "s"}${dealt > 12 ? ", since it is over 12 damage" : ""}), ${t.shield.ablative.value} left${t.shield.ablative.value === 0 ? ", and its ablative is spent" : ""}.` : `The shield's ${t.shield.mitigation} mitigation absorbs the whole hit.`);
    } else {
      const taken = Math.min(dealt, t.shield.value);
      t.shield.value -= taken; r.shield = taken; remaining = mult === 1 ? reduced - taken : Math.ceil((dealt - taken) / mult);
      log(`Shield takes ${taken}${t.shield.mitigation ? ` (${D} − ${t.shield.mitigation} mitigation)` : ""}${mult > 1 ? ` (Disrupting doubles ${reduced})` : ""}${t.shield.value === 0 ? ", and is down" : ""}.`);
      if (remaining > 0) log(`${remaining} overflows past the shield. It can't penetrate.`);
    }
  } else if (w.melee && (t.shield.value > 0 || t.shield.ablative.value > 0)) log("Melee ignores shields.");

  if (remaining <= 0) return r;

  // Suit armor
  let flame = !!w.flame, explosive = !!w.explosive;
  if (t.armor.suit && armorUp) {
    const body = num(shot.bodyPen);
    if (w.melee && body) { r.pen = Math.max(0, r.pen - body); log(`Suit armor: melee Pen gets no bonus from Body (−${body}), so Pen is ${r.pen}.`); }
    if ((flame || explosive) && !shot.ignoreArmor) {
      if (!shieldHit && r.pen > t.armor.rating) log(`Suit armor: Pen ${r.pen} beats Armor Rating ${t.armor.rating}, so the armor does nothing against ${flame ? "flame" : "the blast"}.`);
      else { log(`Suit armor: ${flame ? "flame" : "the blast"} doesn't bypass it unless it penetrates, so it is treated as an ordinary hit.`); flame = false; explosive = false; }
    }
  }

  // 2. Armor
  const ignoresArmor = !!(flame || shot.ignoreArmor);
  let hpBase = remaining;
  if (armorUp && !ignoresArmor) {
    if (!shieldHit && r.pen > t.armor.rating) {
      r.penDamage = Math.min(r.pen - t.armor.rating, D);
      r.penetrated = true;
      log(`Pen ${r.pen} beats Armor Rating ${t.armor.rating}: ${r.penDamage} damage goes straight to HP.`);
    } else if (!shieldHit) log(`Pen ${r.pen} does not beat Armor Rating ${t.armor.rating}.`);

    let toArmor = remaining;
    const mult = w.antiArmor ? 2 : 1;
    if (t.armor.ablative.value > 0) {
      // Ablative plating takes the hit first: one use, or two if the damage is over 12. Nothing reaches the armor HP.
      const uses = Math.min(t.armor.ablative.value, toArmor * mult > 12 ? 2 : 1);
      t.armor.ablative.value -= uses; r.ablative = uses;
      log(`Ablative plating takes the hit (${uses} use${uses === 1 ? "" : "s"}${toArmor * mult > 12 ? ", since it is over 12 damage" : ""}), ${t.armor.ablative.value} left${t.armor.ablative.value === 0 ? ", and it is spent" : ""}.`);
      toArmor = 0; hpBase = 0;
    } else {
      if (!r.penetrated && t.armor.deflect && t.armor.value > 0 && toArmor < t.armor.deflect) {
        log(`Deflect ${t.armor.deflect}: ${toArmor} is under ${t.armor.deflect} and does not penetrate, so it is ignored.`);
        toArmor = 0;
      } else if (!r.penetrated && t.armor.resist) {
        const before = toArmor;
        toArmor = Math.max(0, remaining - t.armor.resist);
        log(`Armor Resist ${t.armor.resist}: ${before} becomes ${toArmor}.`);
      }
      const dealt = toArmor * mult;
      const taken = Math.min(dealt, t.armor.value);
      t.armor.value -= taken; r.armor = taken;
      hpBase = mult === 1 ? dealt - taken : Math.ceil((dealt - taken) / mult);
      log(`Armor takes ${taken}${mult > 1 ? ` (Anti-Armor doubles ${toArmor})` : ""}${t.armor.value === 0 ? ", and breaks" : ""}.`);
      if (hpBase > 0) log(`${hpBase} overflows to HP.`);
    }
  } else if (armorUp && ignoresArmor) {
    log(flame ? "Flame ignores armor." : "Critical hit ignores armor.");
  }

  // Blast Poncho: an explosion that does not beat the Armor Rating does no damage to HP
  const blastSafe = !!(explosive && t.armor.blastPoncho && r.pen <= t.armor.rating && !shot.ignoreArmor);
  // 3. HP. Explosives hit HP with everything that got past the shield, on top of what armor takes.
  if (explosive && armorUp && !ignoresArmor && !blastSafe) {
    hpBase = remaining;
    log(`Explosive: the full ${remaining} also hits HP.`);
  }
  if (blastSafe) { hpBase = 0; r.blastPoncho = true; log(`Blast Poncho: Pen ${r.pen} does not beat Armor Rating ${t.armor.rating}, so the blast does no damage to HP.`); }
  let hpDamage = hpBase * (w.antiPersonnel ? 2 : 1);
  if (hpBase > 0 && w.antiPersonnel) log(`Anti-Personnel doubles ${hpBase} to ${hpDamage}.`);
  if (num(w.rupture) && !shieldHit && !ignoresArmor && (r.penetrated || !armorUp)) {
    r.rupture = Math.min(num(w.rupture), D);
    log(`Rupture ${w.rupture}: +${r.rupture} direct to HP.`);
  }
  let total = hpDamage + r.penDamage + r.rupture;
  if (total > 0 && t.hp.resist) {
    const before = total;
    total = Math.max(0, total - t.hp.resist);
    log(`HP Resist ${t.hp.resist}: ${before} becomes ${total}.`);
  }
  t.hp.value -= total; r.hp = total;
  if (total > 0) log(`HP takes ${total}.`);
  return r;
}

/** Apply a list of hit shots in order. Returns the updated creature and a combined report. */
export function resolveShots(creature, shots, weapon = {}) {
  const t = normalizeCreature(creature);
  t.id = creature.id; t.name = creature.name;
  const hits = shots.map(s => resolveHit(t, s, weapon));
  const sum = k => hits.reduce((n, h) => n + h[k], 0);
  return {
    creature: t, hits,
    totals: { shield: sum("shield"), shieldAblative: sum("shieldAblative"), armor: sum("armor"), ablative: sum("ablative"), hp: sum("hp") },
    staggered: sum("hp") > 0,
    lostHalfAction: hits.some(h => h.penetrated),
    down: t.hp.value <= 0
  };
}

/** What changes on a target's sheet when `c` (the engine's result) replaces `current`. */
export function damageUpdate(current, c) {
  return {
    "system.health.hp.value": c.hp.value, "system.health.armorHp.value": c.armor.value, "system.health.shieldHp.value": c.shield.value,
    ...(current.shield.ablative.max > 0 ? { "system.health.shieldAblative.value": c.shield.ablative.value } : {}),
    ...(current.armor.ablative.max > 0 ? { "system.health.ablative.value": c.armor.ablative.value } : {})
  };
}
