/**
 * Equipping armor and shields. The worn armor fills the character's Armor HP, Armor rating, Resist and Suit;
 * the worn shield fills Shield HP. Only one of each can be worn at a time.
 */
const field = (stats, re) => {
  const k = Object.keys(stats ?? {}).find(n => re.test(n));
  return k ? stats[k] : undefined;
};
const num = v => { const n = parseInt(String(v ?? "").replace(/[^\d-]/g, ""), 10); return Number.isFinite(n) ? n : 0; };

/** What a piece of armor or a shield gives the character, read from its stats and tags. */
export function wornNumbers(item) {
  const st = item.system.stats ?? {};
  const tags = String(field(st, /tags/i) ?? "");
  const tagVal = name => { const m = tags.match(new RegExp(`\\b${name}\\s*(\\d+)`, "i")); return m ? Number(m[1]) : 0; };
  if (item.type === "shield") return { hp: Math.max(0, num(field(st, /^shield health/i))) };
  return {
    hp: Math.max(0, num(field(st, /^armor health/i))),
    rating: num(field(st, /^armor rating/i)),
    resist: tagVal("resist"),
    suit: /\bsuit\b/i.test(tags)
  };
}

const slotOf = item => (item.type === "shield" ? "shield" : "armor");
const isWearable = item => item.type === "armor" || item.type === "shield";

/** Actor update that puts this item's numbers on the sheet (keeping `hp` if given, else full). */
function wearUpdate(item, hp) {
  const w = wornNumbers(item), v = Math.min(hp ?? w.hp, w.hp);
  if (slotOf(item) === "shield") return { "system.health.shieldHp.max": w.hp, "system.health.shieldHp.value": v };
  return { "system.health.armorHp.max": w.hp, "system.health.armorHp.value": v, "system.health.armorRating": w.rating, "system.health.resist": w.resist, "system.suit": w.suit };
}
function clearUpdate(slot) {
  return slot === "shield"
    ? { "system.health.shieldHp.max": 0, "system.health.shieldHp.value": 0 }
    : { "system.health.armorHp.max": 0, "system.health.armorHp.value": 0, "system.health.armorRating": 0, "system.health.resist": 0, "system.suit": false };
}

/** Wear or take off an item. Returns false if it isn't armor or a shield. */
export async function toggleEquipped(actor, item) {
  if (!isWearable(item)) return false;
  const slot = slotOf(item), h = actor.system.health;
  const left = slot === "shield" ? h.shieldHp.value : h.armorHp.value;
  if (item.system.equipped) { // take it off, remembering what's left of it
    await item.update({ "system.equipped": false, "system.hpLeft": left });
    await actor.update(clearUpdate(slot));
    return true;
  }
  const others = actor.items.filter(i => i.id !== item.id && i.system.equipped && slotOf(i) === slot && isWearable(i));
  for (const o of others) await o.update({ "system.equipped": false, "system.hpLeft": left });
  await item.update({ "system.equipped": true });
  await actor.update(wearUpdate(item, item.system.hpLeft ?? undefined));
  return true;
}

/** After a worn item's stats change, refresh the sheet's numbers (current HP is kept, capped at the new max). */
export async function syncEquipped(actor, item) {
  if (!isWearable(item) || !item.system.equipped) return;
  const h = actor.system.health;
  await actor.update(wearUpdate(item, slotOf(item) === "shield" ? h.shieldHp.value : h.armorHp.value));
}

/** A worn item is going away: clear what it filled in. */
export async function unequipForDelete(actor, items) {
  for (const i of items) if (isWearable(i) && i.system.equipped) await actor.update(clearUpdate(slotOf(i)));
}
