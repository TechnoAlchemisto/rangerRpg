/**
 * Equipping armor and shields. The worn armor fills the character's Armor HP, Armor rating, Resist, Deflect, Ablative and Suit;
 * the worn shield fills Shield HP and Mitigation. Only one main armor and one shield can be worn at a time.
 * Armor with no Armor Rating, Armor Health or Ablative (a poncho that only has Deflect, say) is an accessory:
 * it is worn on top of the main armor instead of replacing it.
 */
import { modEquippable, slotConflicts, certWornBonus } from "./modifiers.mjs";
import { isPoncho } from "./poncho.mjs";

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
  if (item.type === "shield") return { hp: Math.max(0, num(field(st, /^shield health/i))), mitigation: tagVal("mitigation"), ablative: tagVal("ablative") };
  const out = {
    hp: Math.max(0, num(field(st, /^armor health/i))), rating: num(field(st, /^armor rating/i)),
    resist: tagVal("resist"), deflect: tagVal("deflect"), ablative: tagVal("ablative"), suit: /\bsuit\b/i.test(tags)
  };
  out.accessory = out.hp === 0 && out.rating === 0 && out.ablative === 0;
  return out;
}

const isWearable = item => item.type === "armor" || item.type === "shield";
const worn = (actor, exclude = []) => actor.items.filter(i => i.type === "armor" && i.system.equipped && !exclude.includes(i.id));
const mainOf = (list) => list.find(i => !wornNumbers(i).accessory);
const wornShield = (actor, exclude = []) => actor.items.find(i => i.type === "shield" && i.system.equipped && !exclude.includes(i.id));

/**
 * The actor update for everything armor-related, from what is worn right now.
 * `keep` = { hp, uses } are the current Armor HP / Ablative uses to carry over (capped at the new maximums); otherwise full.
 */
export function armorUpdate(actor, { keep = {}, exclude = [] } = {}) {
  const list = worn(actor, exclude), main = mainOf(list), m = main ? wornNumbers(main) : null;
  const all = list.map(wornNumbers);
  const cert = certWornBonus(actor.items); // Armor Improvements: the armor itself is stronger
  const hpMax = m ? m.hp + cert.armorHp : 0, usesMax = m?.ablative ?? 0;
  return {
    "system.health.armorHp.max": hpMax, "system.health.armorHp.value": Math.min(keep.hp ?? hpMax, hpMax),
    "system.health.ablative.max": usesMax, "system.health.ablative.value": Math.min(keep.uses ?? usesMax, usesMax),
    "system.health.armorRating": m ? m.rating + cert.armorRating : 0,
    "system.health.resist": all.reduce((n, w) => n + w.resist, 0),
    "system.health.deflect": all.reduce((n, w) => Math.max(n, w.deflect), 0),
    "system.suit": all.some(w => w.suit)
  };
}

/** The actor update for the worn shield (or none). */
export function shieldUpdate(actor, { keep, keepUses, exclude = [] } = {}) {
  const s = wornShield(actor, exclude), w = s ? wornNumbers(s) : { hp: 0, mitigation: 0, ablative: 0 };
  if (s) w.mitigation += certWornBonus(actor.items).mitigation; // Shield Harmonics
  return {
    "system.health.shieldHp.max": w.hp, "system.health.shieldHp.value": Math.min(keep ?? w.hp, w.hp), "system.health.shieldHp.mitigation": w.mitigation,
    "system.health.shieldAblative.max": w.ablative, "system.health.shieldAblative.value": Math.min(keepUses ?? w.ablative, w.ablative)
  };
}

/** Gear and MTs with modifiers: equipping one takes off another in the same slot (one backpack, one frame). */
async function toggleModItem(actor, item) {
  if (item.system.equipped) { await item.update({ "system.equipped": false }); return true; }
  const out = slotConflicts([...actor.items], item);
  for (const o of out) await o.update({ "system.equipped": false });
  await item.update({ "system.equipped": true });
  if (out.length) globalThis.ui?.notifications?.info(`${out.map(o => o.name).join(", ")} taken off: only one ${item.system.modSlot} at a time.`);
  return true;
}

/** Wear or take off an item. Returns false if it isn't armor, a shield, or gear with modifiers. */
export async function toggleEquipped(actor, item) {
  if (modEquippable(item)) return toggleModItem(actor, item);
  if (!isWearable(item)) return false;
  const h = actor.system.health;
  if (item.type === "shield") {
    if (item.system.equipped) {
      await item.update({ "system.equipped": false, "system.hpLeft": h.shieldHp.value, "system.usesLeft": h.shieldAblative?.value ?? 0 });
      await actor.update(shieldUpdate(actor));
      return true;
    }
    for (const o of actor.items.filter(i => i.id !== item.id && i.type === "shield" && i.system.equipped)) await o.update({ "system.equipped": false, "system.hpLeft": h.shieldHp.value, "system.usesLeft": h.shieldAblative?.value ?? 0 });
    await item.update({ "system.equipped": true });
    await actor.update(shieldUpdate(actor, { keep: item.system.hpLeft ?? undefined, keepUses: item.system.usesLeft ?? undefined }));
    return true;
  }
  const w = wornNumbers(item), cur = { hp: h.armorHp.value, uses: h.ablative?.value ?? 0 };
  if (item.system.equipped) { // take it off, remembering what's left of it
    await item.update(w.accessory ? { "system.equipped": false } : { "system.equipped": false, "system.hpLeft": cur.hp, "system.usesLeft": cur.uses });
    await actor.update(armorUpdate(actor, { keep: w.accessory ? cur : {} }));
    return true;
  }
  if (!w.accessory) for (const o of worn(actor).filter(i => i.id !== item.id && !wornNumbers(i).accessory)) await o.update({ "system.equipped": false, "system.hpLeft": cur.hp, "system.usesLeft": cur.uses });
  const otherPonchos = isPoncho(item) ? worn(actor).filter(i => i.id !== item.id && isPoncho(i)) : []; // one poncho at a time
  for (const o of otherPonchos) await o.update({ "system.equipped": false });
  if (otherPonchos.length) globalThis.ui?.notifications?.info(`${otherPonchos.map(o => o.name).join(", ")} taken off: only one poncho at a time.`);
  await item.update({ "system.equipped": true });
  await actor.update(armorUpdate(actor, { keep: w.accessory ? cur : { hp: item.system.hpLeft ?? undefined, uses: item.system.usesLeft ?? undefined } }));
  return true;
}

/** After a worn item's stats change, refresh the sheet's numbers (current HP is kept, capped at the new max). */
export async function syncEquipped(actor, item) {
  if (!isWearable(item) || !item.system.equipped) return;
  const h = actor.system.health;
  if (item.type === "shield") return actor.update(shieldUpdate(actor, { keep: h.shieldHp.value, keepUses: h.shieldAblative?.value ?? 0 }));
  await actor.update(armorUpdate(actor, { keep: { hp: h.armorHp.value, uses: h.ablative?.value ?? 0 } }));
}

/** Worn items are going away: take what they gave off the sheet. */
export async function unequipForDelete(actor, items) {
  const gone = items.filter(i => isWearable(i) && i.system.equipped);
  if (!gone.length) return;
  const ids = gone.map(i => i.id), h = actor.system.health;
  if (gone.some(i => i.type === "armor")) await actor.update(armorUpdate(actor, { exclude: ids, keep: { hp: h.armorHp.value, uses: h.ablative?.value ?? 0 } }));
  if (gone.some(i => i.type === "shield")) await actor.update(shieldUpdate(actor, { exclude: ids, keep: h.shieldHp.value, keepUses: h.shieldAblative?.value ?? 0 }));
}

/** Names of the armor worn right now that has this tag (for example "Clumsy"). */
export function wornWithTag(items, tag) {
  const re = new RegExp(`\\b${tag}\\b`, "i");
  return [...items].filter(i => i.type === "armor" && i.system?.equipped && re.test(String(field(i.system.stats, /tags/i) ?? ""))).map(i => i.name);
}

/** Clumsy: disadvantage on checks to do with agility, stealth or other careful movement. These are the ones the sheet flags. */
export const CLUMSY_SKILLS = ["stealth", "athletics"];
export const CLUMSY_TEXT = names => `Clumsy (${names.join(", ")}): disadvantage on checks having to do with agility, stealth, or other careful movements.`;
