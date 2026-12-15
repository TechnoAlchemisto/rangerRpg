/** NPC rules as pure functions: loadouts, attack numbers, and what an attack costs. No Foundry globals. */
import { parseTags } from "./gear/weapon.mjs";

const n0 = v => { const x = Math.trunc(Number(v)); return Number.isFinite(x) ? x : 0; };
const pos = v => Math.max(0, n0(v));

/**
 * A typed-in attack row dressed as a weapon, so it goes through the same attack dialog and rules as a character's weapon:
 * quick and full attacks, aiming, cover, advantage. Its Hit is the weapon's Accuracy (there is no separate skill),
 * and NPCs don't jam.
 */
export function rowToWeaponInfo(row) {
  const tags = parseTags(row.tags);
  const tv = k => (typeof tags.get(k) === "number" ? tags.get(k) : 0);
  const thrown = tags.has("thrown"), melee = !!row.melee || tags.has("melee");
  const ammoMax = pos(row.ammoMax);
  return {
    name: row.name || "Attack", attachments: { codes: [], changes: {}, notes: [], count: 0 }, stats: { Tags: row.tags ?? "" }, tags, ammoClass: "", ammo: null,
    damageSources: [{ label: "Attack", value: String(row.damage ?? "").trim() }],
    modes: melee ? ["melee"] : thrown ? ["thrown"] : ["ranged"], melee, thrown, typeSkills: [],
    acc: n0(row.hit), recoil: pos(row.recoil), auto: Math.max(1, pos(row.auto) || tv("auto") || 1), range: pos(row.range), damage: String(row.damage ?? "").trim(), pen: pos(row.pen),
    sidearm: tags.has("sidearm"), cqb: tags.has("cqb"), slow: tags.has("slow"), finesse: tags.has("finesse"), explosive: tags.has("explosive"), rending: tags.has("rending"),
    partial: 0, longReload: 0, powerAttack: tags.has("powerattack"), overcharge: false, minDist: tv("mindist") || tv("mindistance"),
    antiPersonnel: tags.has("antipersonnel"), antiArmor: tags.has("antiarmor"), disrupting: tags.has("disrupting"), flame: tags.has("flame"), shallow: tags.has("shallow"), rupture: tv("rupture"),
    reloadProgress: 0, powered: false, twoHanded: tags.has("twohanded"), superheavy: false, mounted: false,
    grenade: thrown && /grenade/i.test(row.name ?? ""), unwieldy: tv("unwieldy"), unreliable: 0, reliable: 0,
    critX: tv("crit") || 20, multishot: tv("multishot") || 1, capMax: ammoMax > 0 ? ammoMax : null, capType: "", rounds: pos(row.ammo), condition: 0
  };
}

/** The weapon skills an NPC attack can use: every one is the same modifier (an NPC has no skills of its own). */
export const npcSkills = (keys, mod) => Object.fromEntries(keys.map(k => [k, n0(mod)]));

export const blankAttack = id => ({ id, name: "New attack", hit: 0, damage: "1d6", pen: 0, auto: 1, range: 0, recoil: 0, tags: "", melee: false, ammo: 0, ammoMax: 0, note: "" });
export const blankLoadout = (id, attackId, name = "Default") => ({
  id, name, attacks: [blankAttack(attackId)], armorMax: 0, rating: 0, resist: 0, deflect: 0, ablative: 0, shieldMax: 0, mitigation: 0, shieldAblative: 0, suit: false, note: ""
});

/** An empty set to build from scratch: no attacks, no gear, no armor. Marked so the sheet can tell it apart from the presets. */
export const customLoadout = id => ({ ...blankLoadout(id, id, "Custom"), attacks: [], gear: [], custom: true });

/** The loadout in use (the first one if the saved id has gone missing). */
export function activeLoadout(system) {
  const list = system.loadouts ?? [];
  return list.find(l => l.id === system.activeLoadout) ?? list[0] ?? null;
}

/** The sheet changes that put a loadout's armor and shield on the NPC (pools start full). */
export function loadoutUpdate(loadout) {
  const L = loadout ?? {};
  return {
    "system.activeLoadout": L.id ?? "",
    "system.health.armorHp.value": pos(L.armorMax), "system.health.armorHp.max": pos(L.armorMax),
    "system.health.armorRating": n0(L.rating), "system.health.resist": n0(L.resist), "system.health.deflect": pos(L.deflect),
    "system.health.ablative.value": pos(L.ablative), "system.health.ablative.max": pos(L.ablative),
    "system.health.shieldHp.value": pos(L.shieldMax), "system.health.shieldHp.max": pos(L.shieldMax),
    "system.health.shieldHp.mitigation": pos(L.mitigation),
    "system.health.shieldAblative.value": pos(L.shieldAblative), "system.health.shieldAblative.max": pos(L.shieldAblative),
    "system.suit": !!L.suit
  };
}

/** Elite and variant reminders for the sheet. */
export function eliteNotes(system) {
  if (!system.elite) return [];
  const a = system.attrs ?? {};
  const top = Object.entries({ Agility: a.agi, Body: a.body, Ego: a.ego, Wits: a.wits }).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k]) => k);
  return [`Elite: a second turn each round at initiative ${Math.trunc((system.initiative ?? 0) / 2)}.`, `Advantage on saves to ${top.join(" and ")}.`];
}

/** A loadout's gear: the ids of the actor's items (weapons, armor, shields) that belong to it. */
export const gearIds = loadout => new Set(loadout?.gear ?? []);

/**
 * The same shape as `attackInfo`, for a catalog weapon an NPC carries. `w` is `weaponInfo(item)`, so fitted attachments
 * and loaded ammo are already in the numbers. The NPC's own skill modifier replaces a character's weapon skill.
 */
export function itemAttackInfo(w, npcHit = 0) {
  const melee = !!w.melee && !w.thrown;
  const tracked = w.capMax != null && w.capMax > 0 && !melee;
  return {
    name: w.name, hit: n0(npcHit) + n0(w.acc), damage: String(w.damage ?? "").trim(), pen: pos(w.pen),
    auto: Math.max(1, pos(w.auto) || 1), recoil: pos(w.recoil), range: pos(w.range), critX: w.critX || 20, multishot: w.multishot || 1, melee,
    flags: {
      melee, antiPersonnel: !!w.antiPersonnel, antiArmor: !!w.antiArmor, disrupting: !!w.disrupting,
      rupture: w.rupture || 0, flame: !!w.flame, explosive: !!w.explosive, shallow: !!w.shallow
    },
    ammoMax: tracked ? w.capMax : 0, ammo: tracked ? pos(w.rounds) : 0
  };
}
