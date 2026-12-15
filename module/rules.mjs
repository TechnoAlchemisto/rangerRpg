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
export function deriveStats({ attrs, level, bonus, powered = false, meleeExpert = false }) {
  const { agi, body, ego, wits } = attrs;
  const max = level >= RANGER.maxLevel;
  const speed = roundAway(6 + agi / 2) + bonus.speed + (powered ? 2 : 0); // Powered armor: movement +2
  return {
    maxWounds: 2 + Math.trunc(body / 3) + bonus.maxWounds + (max ? 1 : 0),
    maxHP: 10 + body + bonus.maxHP,
    evasion: 10 + bonus.evasion,
    initiative: roundAway(agi + wits) + bonus.initiative + (max ? 2 : 0),
    speed,
    advance: Math.trunc(speed / 2) + bonus.advance,
    maxLoad: 26 + 3 * body + bonus.maxLoad + (powered ? 30 : 0), // Powered armor: load limit +30
    pres: roundAway(ego / 2),
    meleePen: meleeExpert ? body : roundAway(body / 2) // Melee Expert: equal to Body
  };
}

/** The Cross Training level (0, 1 or 2) among the names of the certifications a character has. */
export function crossTrainingLevel(names) {
  let lvl = 0;
  for (const n of names ?? []) { const m = /^\s*cross training\s+(i{1,2})\s*$/i.exec(String(n)); if (m) lvl = Math.max(lvl, m[1].length); }
  return lvl;
}

/**
 * Effective weapon skill value, honouring main/secondary roles unless manual.
 * `cross` is the Cross Training level: I makes the secondary skill as high as the main one, II adds a third main skill.
 */
export function weaponSkillValue(system, key, cross = 0) {
  if (!system.weapons.manual) {
    if (key === system.weapons.main) return mainWeaponSkill(system.level);
    if (key === system.weapons.secondary) return cross >= 1 ? mainWeaponSkill(system.level) : secondaryWeaponSkill(system.level);
    if (cross >= 2 && key === system.weapons.third) return mainWeaponSkill(system.level);
  }
  return system.skills[key] ?? 0;
}

/** Hover text for a weapon skill that Cross Training has changed, or "". */
export function crossTrainingNote(system, key, cross = 0) {
  if (system.weapons.manual || cross < 1) return "";
  const main = mainWeaponSkill(system.level);
  if (key === system.weapons.secondary) return `Cross Training I: your secondary weapon skill is always as high as your main one. It is ${main} instead of ${secondaryWeaponSkill(system.level)}.`;
  if (cross >= 2 && key === system.weapons.third) return `Cross Training II: this is your third main weapon skill, so it is as high as your main skill (${main}).`;
  return "";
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

/**
 * Where each calculated stat comes from, for the hovers on the sheet: a formula and the lines that add up to it
 * (base, attribute, manual bonus, max level, powered armor, Load penalty). `d` is the finished derived data.
 * Keep this in step with deriveStats and loadMovement above.
 */
export function statBreakdown({ attrs, level, bonus, powered = false }, d) {
  const { agi, body, ego, wits } = attrs;
  const max = level >= RANGER.maxLevel;
  const sg = n => (n >= 0 ? `+${n}` : `${n}`);
  // `bonus` here is the manual bonus only; equipped items are listed by name from d.modSources
  const manual = k => [...(bonus[k] ? [`Manual bonus (Calculated stats table): ${sg(bonus[k])}`] : []), ...(d.modSources?.[k] ?? []).map(m => `${m.name}: ${sg(m.value)}`)];
  const out = {
    maxHP: { formula: "10 + Body + bonus", lines: ["Base: 10", `Body: ${sg(body)}`, ...manual("maxHP")] },
    maxWounds: { formula: "2 + Body ÷ 3 (rounded down) + bonus", lines: ["Base: 2", `Body ${body} ÷ 3, rounded down: ${sg(Math.trunc(body / 3))}`, ...manual("maxWounds"), ...(max ? ["Max level reward: +1"] : [])] },
    evasion: { formula: "10 + bonus", lines: ["Base: 10", ...manual("evasion")] },
    initiative: { formula: "Agility + Wits + bonus", lines: [`Agility ${agi} + Wits ${wits}: ${sg(roundAway(agi + wits))}`, ...manual("initiative"), ...(max ? ["Max level reward: +2"] : [])] },
    speed: { formula: "6 + Agility ÷ 2 (rounded up) + bonus", lines: ["Base: 6", `Agility ${agi} ÷ 2, rounded up: ${sg(roundAway(agi / 2))}`, ...manual("speed"), ...(powered ? ["Powered armor: +2"] : [])] },
    advance: { formula: "Speed ÷ 2 (rounded down) + bonus", lines: [`Speed ${d.speed} ÷ 2, rounded down: ${sg(Math.trunc(d.speed / 2))}`, ...manual("advance")] },
    maxLoad: { formula: "26 + 3 × Body + bonus", lines: ["Base: 26", `3 × Body ${body}: ${sg(3 * body)}`, ...manual("maxLoad"), ...(powered ? ["Powered armor: +30"] : [])] },
    pres: { formula: "Ego ÷ 2 (rounded up)", lines: [`Ego ${ego} ÷ 2, rounded up: ${sg(roundAway(ego / 2))}`] },
    meleePen: d.meleeExpert ? { formula: "Body (Melee Expert)", lines: [`Melee Expert: your Melee Penetration Bonus equals your Body, ${sg(body)}`] } : { formula: "Body ÷ 2 (rounded up)", lines: [`Body ${body} ÷ 2, rounded up: ${sg(roundAway(body / 2))}`] }
  };
  if (d.baseSpeed !== undefined && d.baseSpeed !== d.speed) {
    const why = d.speed === 0 ? "Immobilized (Load at double max): no movement" : `Over Encumbered: speed halved, rounded down (${d.baseSpeed} → ${d.speed})`;
    out.speed.lines.push(why);
    if (d.speed === 0) out.advance.lines.push("Immobilized: no movement");
  }
  return out;
}

/** The hover text for one stat: formula, the lines, and the total (one per line). */
export function statTip(entry, total) {
  return [`${entry.formula}`, ...entry.lines.map(l => `• ${l}`), `Total: ${total}`].join("<br>");
}
