/** NPC rules as pure functions: loadouts, attack numbers, and what an attack costs. No Foundry globals. */
import { parseTags } from "./gear/weapon.mjs";

const n0 = v => { const x = Math.trunc(Number(v)); return Number.isFinite(x) ? x : 0; };
const pos = v => Math.max(0, n0(v));

export const blankAttack = id => ({ id, name: "New attack", hit: 0, damage: "1d6", pen: 0, auto: 1, range: 0, recoil: 0, tags: "", melee: false, ammo: 0, ammoMax: 0, note: "" });
export const blankLoadout = (id, attackId, name = "Default") => ({
  id, name, attacks: [blankAttack(attackId)], armorMax: 0, rating: 0, resist: 0, deflect: 0, ablative: 0, shieldMax: 0, mitigation: 0, suit: false, note: ""
});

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
    "system.suit": !!L.suit
  };
}

/** An attack row -> the numbers and flags the attack and damage engines read. */
export function attackInfo(a) {
  const tags = parseTags(a.tags);
  const tv = k => (typeof tags.get(k) === "number" ? tags.get(k) : 0);
  const melee = !!a.melee || tags.has("melee");
  return {
    name: a.name || "Attack", hit: n0(a.hit), damage: String(a.damage ?? "").trim(), pen: pos(a.pen),
    auto: Math.max(1, pos(a.auto) || tv("auto") || 1), recoil: pos(a.recoil), range: pos(a.range),
    critX: tv("crit") || 20, multishot: tv("multishot") || 1, melee,
    flags: {
      melee, antiPersonnel: tags.has("antipersonnel"), antiArmor: tags.has("antiarmor"), disrupting: tags.has("disrupting"),
      rupture: tv("rupture"), flame: tags.has("flame"), explosive: tags.has("explosive"), shallow: tags.has("shallow")
    },
    ammoMax: pos(a.ammoMax), ammo: pos(a.ammo)
  };
}

/** The modifiers `resolveAttack` wants, for one target. Mode is "adv", "dis" or "normal". */
export function npcMods(info, { bonus = 0, mode = "normal", pulls = 1 } = {}, evasion = 10) {
  const p = Math.min(Math.max(1, pos(pulls) || 1), info.auto);
  return {
    flat: info.hit + n0(bonus), mode, critThreshold: Math.max(2, info.critX), multishot: info.multishot, pulls: p,
    recoil: info.recoil, evasion: n0(evasion), pen: info.pen, extreme: false, kindRanged: false, autoMiss: null,
    ammoSpent: info.ammoMax > 0 ? p * info.multishot : 0
  };
}

/** Can the attack be made with the ammo it has left? Attacks with no ammo limit (ammoMax 0) always can. */
export const hasAmmo = (info, spent) => info.ammoMax === 0 || info.ammo >= spent;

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
