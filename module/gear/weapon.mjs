/** Reads a weapon Item's catalog stats into the numbers and flags the attack rules need. Pure functions. */

import { addToFormula, ammoEffects, applyAmmoTags, weaponAmmoClass } from "../ammo.mjs";
import { applyAttachments, weaponFacts, bracketCodes, toNum } from "../attachments.mjs";

const TYPE_SKILL = { pistol: "pistols", shotgun: "shotgun", longarm: "longarm", carbine: "carbine", heavy: "heavy", ordnance: "ordnance", exotic: "exotic" };

/** "6 s" -> { max: 6, type: "s" }. Only the first line (profiles are split per Item). Null if there is no capacity. */
export function parseCapacity(v) {
  const first = String(v ?? "").split("\n")[0].trim();
  const m = first.match(/^(\d+)\s*([a-z])?\*?$/i);
  return m ? { max: Number(m[1]), type: (m[2] ?? "").toLowerCase() } : null;
}

const num = v => {
  if (typeof v === "number") return v;
  const m = String(v ?? "").trim().match(/^[+-]?\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
};

/** "Crit 18, Anti-Personnel, Multi-Shot 2" -> Map { crit: 18, antipersonnel: true, multishot: 2 } */
export function parseTags(str) {
  const tags = new Map();
  for (const raw of String(str ?? "").split(/[,\n]/)) {
    const t = raw.trim();
    if (!t || /^-+$/.test(t)) continue;
    const m = t.match(/^(.*?)(?:\s+(\d+))?\*?$/);
    const key = m[1].toLowerCase().replace(/[^a-z]/g, "");
    if (key) tags.set(key, m[2] !== undefined ? Number(m[2]) : true);
  }
  return tags;
}

/** Thrown weapons list range as "20 + 2 * Body". */
function parseRange(v, body) {
  const m = String(v ?? "").match(/^\s*(\d+)\s*\+\s*(\d+)\s*\*\s*Body\s*$/i);
  return m ? Number(m[1]) + Number(m[2]) * body : num(v);
}

/** A usable dice formula, or null for weapons that deal no damage ("-"). */
export function parseDamage(v) {
  if (typeof v === "number") return String(v);
  const s = String(v ?? "").trim();
  return /\d/.test(s) && /^[\dd+\-*\s()]+$/i.test(s) ? s : null;
}

/** The weapon skills that drive a catalog weapon (from its Type, plus melee), for "recommended" filtering. */
export function weaponSkillKeys(fields = {}) {
  const typeKey = Object.keys(fields).find(k => /^type$/i.test(k));
  const tagKey = Object.keys(fields).find(k => /tags/i.test(k));
  const typeStr = String(fields[typeKey] ?? "").toLowerCase();
  const keys = new Set(typeStr.replace(/\([^)]*\)/g, "").split(/\n|\/|,|\bor\b/).map(t => TYPE_SKILL[t.trim()]).filter(Boolean));
  if (/\bmelee\b/i.test(String(fields[tagKey] ?? "")) || /^melee/i.test(String(fields["Standard Ammo"] ?? "")) || /\bmelee\b/.test(typeStr)) keys.add("melee");
  return [...keys];
}

export function weaponInfo(item, { body = 0, powered = false } = {}) {
  const rawStats = item.system.stats ?? {};
  // Fitted attachments change the weapon's numbers and tags before anything else is read from it
  const atts = item.system.attachments ?? [];
  let fitted = null;
  if (atts.length) {
    const auto = toNum(rawStats.Auto) || parseTags(Object.entries(rawStats).find(([k]) => /tags/i.test(k))?.[1]).get("auto") || 1;
    fitted = applyAttachments(rawStats, atts, { ...weaponFacts(rawStats, { load: item.system.load, rarity: item.system.rarity, tableKey: item.system.tableKey }), auto });
  }
  const st = fitted?.stats ?? rawStats;
  const tagKey = Object.keys(st).find(k => /tags/i.test(k));
  // Loaded ammo changes the weapon's numbers and tags (a snapshot of the stack kept on the weapon)
  const loaded = item.system.loadedAmmo ?? null;
  const fx = ammoEffects(loaded?.stats);
  const tagStr = fx.tagOps.length ? applyAmmoTags(tagKey ? st[tagKey] : "", fx.tagOps) : (tagKey ? st[tagKey] : "");
  const tags = parseTags(tagStr);
  const tv = k => (typeof tags.get(k) === "number" ? tags.get(k) : 0);
  const typeStr = String(st.Type ?? "").toLowerCase();
  const ammoStr = String(st["Standard Ammo"] ?? "");
  const melee = tags.has("melee") || /^melee/i.test(ammoStr) || /\bmelee\b/.test(typeStr);
  const thrown = tags.has("thrown") || /\bthrown\b/.test(typeStr);
  const modes = thrown && melee ? ["thrown", "melee"] : melee ? ["melee"] : thrown ? ["thrown"] : ["ranged"];
  const typeSkills = [...new Set(typeStr.replace(/\([^)]*\)/g, "").split(/\n|\/|,|\bor\b/).map(s => s.trim()).map(s => TYPE_SKILL[s]).filter(Boolean))];
  const cap = parseCapacity(st.Capacity);
  const autoStat = num(st.Auto);
  const baseDamage = parseDamage(st.Damage), baseRange = parseRange(st.Range, body);
  const damage = addToFormula(baseDamage, fx.dmg);
  return {
    name: item.name,
    attachments: { codes: bracketCodes(atts), changes: fitted?.changes ?? {}, notes: fitted?.notes ?? [], count: atts.length },
    stats: tagKey && fx.tagOps.length ? { ...st, [tagKey]: tagStr } : st, tags,
    ammoClass: weaponAmmoClass(st),
    ammo: loaded ? { name: loaded.name, effects: fx.labels, changes: fx.any } : null,
    /** Where the damage formula comes from, for the damage breakdown on attack cards. */
    damageSources: baseDamage ? [{ label: "Weapon", value: baseDamage }, ...(fx.dmg ? [{ label: loaded.name, value: fx.dmgText }] : [])] : [],
    modes, melee, thrown, typeSkills,
    acc: num(st.Accuracy) + fx.acc, recoil: Math.max(0, num(st.Recoil) + fx.recoil - (powered ? 1 : 0)), // Powered: recoil -1
    auto: autoStat >= 1 ? autoStat : tv("auto") || 1,
    range: baseRange > 0 ? Math.max(1, baseRange + fx.range) : baseRange, damage, pen: Math.max(0, num(st.Penetration) + fx.pen),
    sidearm: tags.has("sidearm"), cqb: tags.has("cqb"), slow: tags.has("slow"), finesse: tags.has("finesse"),
    explosive: tags.has("explosive"), rending: tags.has("rending"),
    partial: tv("partialreload"), longReload: tv("longreload"),
    powerAttack: tags.has("powerattack"), overcharge: tags.has("overcharge"), minDist: tv("mindist") || tv("mindistance"), antiPersonnel: tags.has("antipersonnel"), antiArmor: tags.has("antiarmor"), disrupting: tags.has("disrupting"),
    flame: tags.has("flame"), shallow: tags.has("shallow"), rupture: tv("rupture"),
    reloadProgress: item.system.reloadProgress ?? 0,
    powered, twoHanded: tags.has("twohanded"),
    /** Grenades (any thrown weapon whose ammo is "Grenade") drift when they miss, whether or not they explode. */
    superheavy: tags.has("superheavy"), mounted: !!item.system.mounted,
    grenade: thrown && (/grenade/i.test(ammoStr) || /grenade/i.test(item.name ?? "")),
    unwieldy: Math.max(0, tv("unwieldy") - (powered ? 4 : 0)), // Powered: Unwieldy -4
    unreliable: tv("unreliable"), reliable: tv("reliable"),
    critX: tv("crit") || 20, multishot: tv("multishot") || 1,
    capMax: item.system.capacityMax != null ? item.system.capacityMax + (fitted?.capDelta ?? 0) : cap?.max ?? null, capType: cap?.type ?? "",
    rounds: item.system.rounds ?? 0, condition: item.system.condition ?? 0
  };
}

/** How many of this item count toward load and cost: grenades are carried in numbers, other weapons are one each. */
export function weaponCount(item) {
  if (item.type !== "weapon") return 1;
  let grenade = false;
  try { grenade = weaponInfo(item).grenade; } catch { /* not a weapon we can read */ }
  return grenade ? Math.max(0, Math.trunc(item.system.qty ?? 1)) : 1;
}
