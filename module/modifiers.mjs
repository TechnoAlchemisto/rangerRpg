/**
 * Stat modifiers from equipment (Support Frame, Hullplate Armor, backpacks...). No Foundry globals, so it is testable.
 * An item can carry `modifiers` (Initiative, Speed, Evasion... as numbers). They apply only while the item is equipped.
 * Armor is equipped from its row, as before. Gear and MTs get an Equip button once they have modifiers or a slot.
 * A slot ("backpack", "frame") allows one equipped item at a time.
 */
import { RANGER } from "./config.mjs";

export const MOD_KEYS = Object.keys(RANGER.bonusStats);
export const SLOTS = { "": "No slot", backpack: "Backpack (only one)", frame: "Frame (only one)", rig: "Rig (only one)" };

/** Keep only the known stats, as whole numbers, dropping zeros. */
export function cleanModifiers(obj) {
  const out = {};
  for (const k of MOD_KEYS) {
    const n = Math.trunc(Number(obj?.[k]));
    if (Number.isFinite(n) && n !== 0) out[k] = n;
  }
  return out;
}

const TAG_STATS = { speed: "speed", init: "initiative", initiative: "initiative", evasion: "evasion", advance: "advance", hp: "maxHP", wounds: "maxWounds", ld: "maxLoad", load: "maxLoad", "max ld": "maxLoad", "max load": "maxLoad" };

/** Armor's own tags such as "-2 Speed" or "-5 Init" are its modifiers: read them from the catalog text. */
export function tagModifiers(stats) {
  const key = Object.keys(stats ?? {}).find(k => /tags/i.test(k));
  const out = {};
  for (const raw of String(key ? stats[key] ?? "" : "").split(/[,\n]/)) {
    const m = raw.trim().replace(/\.$/, "").match(/^([+-]?\d+)\s+(.+)$/);
    const stat = m && TAG_STATS[m[2].trim().toLowerCase()];
    if (stat) out[stat] = (out[stat] ?? 0) + Number(m[1]);
  }
  return out;
}

/**
 * What an item changes while equipped. Armor: the numbers in its tags, and anything set in Advanced modifiers
 * replaces the tag's number for that stat. Gear and MTs: only what is set in Advanced modifiers.
 */
export function effectiveModifiers(item) {
  const manual = cleanModifiers(item.system?.modifiers);
  return item.type === "armor" ? { ...tagModifiers(item.system?.stats), ...manual } : manual;
}

export const hasModifiers = item => Object.keys(effectiveModifiers(item)).length > 0;

/** Does this item get an Equip button for its modifiers (gear and MTs; armor and shields already have one)? */
export const modEquippable = item => (item.type === "gear" || item.type === "mt") && (hasModifiers(item) || !!item.system?.modSlot);

const sg = n => (n > 0 ? `+${n}` : `${n}`);

/** Sums of every equipped item's modifiers, and which item gave what (for the stat hovers). */
export function modifierTotals(items) {
  const totals = {}, sources = {};
  for (const it of items) {
    if (!it.system?.equipped) continue;
    for (const [k, v] of Object.entries(effectiveModifiers(it))) {
      totals[k] = (totals[k] ?? 0) + v;
      (sources[k] ??= []).push({ name: it.name, value: v });
    }
  }
  return { totals, sources };
}

// ---- Certifications that are flat bonuses ----------------------------------------------------------------

const certKey = name => String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Certifications that just add to a stat. `series` groups tiers of one certification: only the highest tier counts
 * (each tier is written as the full amount, like "Pack Mule II: +15 Max Load"). Change `series` here if a table says they add up.
 */
export const CERT_STATS = {
  "pack mule i": { stat: "maxLoad", value: 10, series: "pack mule" },
  "pack mule ii": { stat: "maxLoad", value: 15, series: "pack mule" },
  "lightning reflexes": { stat: "initiative", value: 4 },
  "precognition": { stat: "initiative", value: 2 },
  "swift advance": { stat: "advance", value: 1 }
};

/** Certifications that change what armor and shields give while worn (see equip.mjs). */
export const CERT_WORN = {
  "armor improvements": { armorHp: 2, armorRating: 1 },
  "shield harmonics i": { mitigation: 1, series: "shield harmonics" },
  "shield harmonics ii": { mitigation: 2, series: "shield harmonics" }
};

/** Keep the best tier of each series. */
function bestTiers(entries, valueOf) {
  const out = new Map();
  for (const e of entries) {
    const k = e.def.series ?? certKey(e.name);
    if (!out.has(k) || valueOf(e.def) > valueOf(out.get(k).def)) out.set(k, e);
  }
  return [...out.values()];
}

const certEntries = (items, table) => [...items].filter(i => i.type === "certification").map(i => ({ name: i.name, def: table[certKey(i.name)] })).filter(e => e.def);

/** Stat bonuses from the certifications a character has: { totals, sources }, shaped like modifierTotals. */
export function certModifierTotals(items) {
  const totals = {}, sources = {};
  for (const { name, def } of bestTiers(certEntries(items, CERT_STATS), d => d.value)) {
    totals[def.stat] = (totals[def.stat] ?? 0) + def.value;
    (sources[def.stat] ??= []).push({ name, value: def.value });
  }
  return { totals, sources };
}

/** What certifications add to worn armor and shield: { armorHp, armorRating, mitigation }. */
export function certWornBonus(items) {
  const out = { armorHp: 0, armorRating: 0, mitigation: 0 };
  for (const { def } of bestTiers(certEntries(items, CERT_WORN), d => d.mitigation ?? 0)) {
    out.armorHp += def.armorHp ?? 0; out.armorRating += def.armorRating ?? 0; out.mitigation += def.mitigation ?? 0;
  }
  return out;
}

/** Does the character have a certification by this name (any tier suffix kept as written)? */
export const hasCertNamed = (items, name) => [...items].some(i => i.type === "certification" && certKey(i.name) === certKey(name));
export const isWornCert = name => certKey(name) in CERT_WORN;

/** "Max Load +10", "Speed +2" ... for chips on an item row. */
export const modifierChips = modifiers => Object.entries(cleanModifiers(modifiers)).map(([k, v]) => ({ key: k, text: `${RANGER.bonusStats[k]} ${sg(v)}` }));

/** Other equipped items in the same slot, which have to come off when this one goes on. */
export const slotConflicts = (items, item) => {
  const slot = item.system?.modSlot;
  return slot ? items.filter(i => i.id !== item.id && i.system?.equipped && i.system?.modSlot === slot) : [];
};

/** Modifiers and slot for known catalog items, so adding them from the library is already set up. */
const SEEDS = {
  "atlanttech support frame": { modifiers: { maxLoad: 10, speed: 2 }, modSlot: "frame", zeroLoadEquipped: true },
  "wetworx ergonomic backpack": { modifiers: { maxLoad: 4 }, modSlot: "backpack" },
  "objeko support rig": { modifiers: { maxLoad: 2 }, modSlot: "rig" }
};
export const seedFor = name => SEEDS[String(name ?? "").trim().toLowerCase()] ?? null;

/**
 * Tags like "-2 Speed" or "-5 Init" are already shown as modifier chips once the item has that modifier,
 * so they are dropped from the tag list instead of appearing twice. Tags that don't match stay.
 */
export function dropModifierTags(tags, modifiers) {
  const mods = cleanModifiers(modifiers);
  return tags.filter(t => {
    const m = String(t.name).trim().replace(/\.$/, "").match(/^([+-]?\d+)\s+(.+)$/);
    const key = m && TAG_STATS[m[2].trim().toLowerCase()];
    return !(key && mods[key] === Number(m[1]));
  });
}
