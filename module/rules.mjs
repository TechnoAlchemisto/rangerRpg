/** Pure rules functions (no Foundry globals) so they can be shared with the web app. */
import { RANGER } from "./config.mjs";

const roundAway = n => (n >= 0 ? Math.ceil(n) : Math.floor(n));

export const mainWeaponSkill = level => level + 1;
export const secondaryWeaponSkill = level => Math.floor((level + 1) / 2);
export const certPointsForLevel = level => (level % 2 === 1 ? 2 : 1);
/** Civil certification points: one every 3 levels (the rules are still a work in progress). */
export const civilPointsForLevel = level => (level % 3 === 0 ? 1 : 0);
export const attributeBudget = level => 7 + (level - 1);
export const skillBudget = (level, wits) =>
  4 + 2 * Math.floor(Math.max(0, wits) / 2) + 2 * Math.floor(level / 2) + (level >= RANGER.maxLevel ? 4 : 0);

/** Derived stats from attributes, level and manual bonuses. */
export function deriveStats({ attrs, level, bonus, powered = false }) {
  const { agi, body, ego, wits } = attrs;
  const max = level >= RANGER.maxLevel;
  const speed = roundAway(6 + agi / 2) + bonus.speed + (powered ? 2 : 0); // Powered armor: movement +2
  return {
    maxWounds: 2 + Math.trunc(body / 3) + bonus.maxWounds + (max ? 1 : 0),
    maxHP: 10 + body + bonus.maxHP,
    evasion: 8 + bonus.evasion,
    initiative: roundAway(agi + wits) + bonus.initiative + (max ? 2 : 0),
    speed,
    advance: Math.trunc(speed / 2) + bonus.advance,
    maxLoad: 26 + 3 * body + bonus.maxLoad + (powered ? 30 : 0), // Powered armor: load limit +30
    pres: roundAway(ego / 2),
    meleePen: roundAway(body / 2)
  };
}

/** Effective weapon skill value, honouring main/secondary roles unless manual. */
export function weaponSkillValue(system, key) {
  if (!system.weapons.manual) {
    if (key === system.weapons.main) return mainWeaponSkill(system.level);
    if (key === system.weapons.secondary) return secondaryWeaponSkill(system.level);
  }
  return system.skills[key] ?? 0;
}

/** Returns an update object and messages for a level up, or null at max level. */
export function levelUp(system) {
  if (system.level >= RANGER.maxLevel) return null;
  const level = system.level + 1;
  const gain = certPointsForLevel(level);
  const civil = civilPointsForLevel(level);
  const update = { "system.level": level, "system.certPoints": system.certPoints + gain };
  if (civil) update["system.civilPoints"] = (system.civilPoints ?? 0) + civil;
  const messages = [`Level ${level}: +1 attribute point`];
  if (level % 2 === 0) messages.push("+2 to a general skill");
  messages.push(`+${gain} certification point${gain === 1 ? "" : "s"}`);
  if (civil) messages.push("+1 civil certification point");
  if (level >= RANGER.maxLevel) {
    update["system.luck"] = system.luck + 1;
    messages.push("Max level: +1 Luck, +2 to two skills, +1 Wound, +2 Initiative");
  }
  return { update, messages };
}

export function levelDown(system) {
  if (system.level <= 1) return null;
  return {
    "system.level": system.level - 1,
    "system.certPoints": Math.max(0, system.certPoints - certPointsForLevel(system.level)),
    "system.civilPoints": Math.max(0, (system.civilPoints ?? 0) - civilPointsForLevel(system.level)),
    "system.luck": system.level >= RANGER.maxLevel ? Math.max(0, system.luck - 1) : system.luck
  };
}

/**
 * Points a character has earned but not spent: Attribute points, Skill points and Certification points.
 * Only what is left over is listed (overspent is not "unspent").
 */
export function unspentPoints({ attrSpent, attrBudget, skillSpent, skillBudget, certUnspent, civilUnspent = 0 }) {
  return [
    { label: "Attribute", left: attrBudget - attrSpent },
    { label: "Skill", left: skillBudget - skillSpent },
    { label: "Certification", left: certUnspent },
    { label: "Civil certification", left: civilUnspent }
  ].filter(p => p.left > 0).map(p => ({ ...p, text: `${p.left} ${p.label} point${p.left === 1 ? "" : "s"}` }));
}

/**
 * What being over your Load does (rules text), or null when Load is fine.
 * Over max Load: no Advance or moving while reloading, half speed, last in initiative, disadvantage on Body, Stealth
 * and reflex checks. At double max you can't move or act. These are shown as alerts, not applied automatically.
 */
export function loadAlert(load, maxLoad) {
  if (!(maxLoad > 0) || load <= maxLoad) return null;
  if (load >= 2 * maxLoad) return {
    level: "double", chip: "Immobilized", title: `Load ${load} is double your max (${maxLoad})`,
    lines: ["You cannot move or take any actions.", "Drop things or take off your backpack (a half action) to get back under."]
  };
  return {
    level: "over", chip: "Over Encumbered", title: `Over your max Load (${load} / ${maxLoad})`,
    lines: [
      "You can no longer Advance or move while reloading.",
      "Your speed is halved (round down).",
      "You always go last in initiative.",
      "You have disadvantage on all checks to do with your body, stealth, or reflexes."
    ]
  };
}

/**
 * Speed and Advance once Load is taken into account: halved (round down) when over max Load, none at double.
 * Advance is half of Speed plus the manual bonus, so it follows the halved Speed.
 */
export function loadMovement(load, maxLoad, speed, advanceBonus = 0) {
  if (!(maxLoad > 0) || load <= maxLoad) return { speed, advance: Math.trunc(speed / 2) + advanceBonus };
  if (load >= 2 * maxLoad) return { speed: 0, advance: 0 };
  const half = Math.floor(speed / 2);
  return { speed: half, advance: Math.trunc(half / 2) + advanceBonus };
}
