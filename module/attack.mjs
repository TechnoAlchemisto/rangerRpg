/**
 * Attack rules from the Combat Actions doc, as pure functions. The Foundry glue (module/attack-roll.mjs)
 * supplies the dice; tests supply fixed numbers.
 */

const SKILL_BY_MODE_FALLBACK = { thrown: ["exotic"], ranged: ["pistols"] };

export const COVER = { none: 0, soft: -3, hard: -6 };

/** Skills that can drive this weapon in the chosen mode. */
export function skillsFor(info, mode) {
  if (mode === "melee") return ["melee"];
  return info.typeSkills.length ? info.typeSkills : SKILL_BY_MODE_FALLBACK[mode] ?? ["exotic"];
}

export const isTracked = (info, mode) => info.capMax != null && mode !== "melee";

/** Every modifier, advantage and limit for an attack. `actor` = { weaponSkills, meleePen }. */
export function computeModifiers(info, actor, o) {
  const parts = [], notes = [];
  let adv = 0, dis = 0;
  const mode = o.mode;
  const push = (label, value) => { if (value) parts.push({ label, value }); };

  const skill = o.skill ?? skillsFor(info, mode)[0];
  parts.push({ label: "Skill", value: actor.weaponSkills[skill] ?? 0 });
  push("Weapon ACC", info.acc);

  const quick = o.attackType === "quick";
  if (quick && o.aim === "acc") push("Aim", 2);
  push("Cover", COVER[o.cover] ?? 0);
  if (o.moved && info.unwieldy) push("Unwieldy", -info.unwieldy);
  const overcharged = !quick && !!o.overcharge && info.overcharge;
  if (overcharged) notes.push(`Overcharge: uses 1 extra round and the attack is Anti-Personnel. When you hit, it arcs to another target within range 7 of the last one hit (roll that by hand, with accuracy only and no Weapons skill).`);
  if (info.minDist) notes.push(`Min. Distance ${info.minDist}: check by hand that the target is at least ${info.minDist} away. If it is closer, it does 1d6 damage with Pen 0 instead.`);
  if (!quick && info.powerAttack && !info.antiPersonnel) notes.push("Power Attack: this full attack counts as Anti-Personnel (double damage to HP).");
  if (o.hands === "onehand") push(info.powered ? "One-handed (Powered)" : "One-handed", info.powered ? -3 : -8);
  if (o.hands === "dualauto" && !quick) {
    if (info.auto >= 2) push("Dual sidearms", -4);
    else notes.push("Auto 1: this weapon can't fire automatically, so no dual sidearm penalty");
  }
  if (o.hands === "offhand") push("Off-hand", -4);
  // Superheavy weapons need mounting (Powered armor waives it)
  const unmounted = mode === "ranged" && info.superheavy && !info.mounted && !info.powered;
  if (unmounted) push("Superheavy, not mounted", -6);
  if (o.visibility === "dark") push("Pitch black", -10);
  if (o.visibility === "low") { dis++; notes.push("Low light: disadvantage"); }

  let autoMiss = null;
  const d = Number.isFinite(o.distance) ? o.distance : null;
  let extreme = false;
  if (mode !== "melee" && d !== null && info.range > 0) {
    if (d > info.range * 2) {
      if (o.extreme) { extreme = true; push("Extreme range", -10); }
      else autoMiss = "Target is beyond double the weapon's range";
    } else if (d > info.range) { dis++; notes.push("Outside effective range: disadvantage"); }
  }
  if (mode === "ranged" && o.inMelee) { dis++; notes.push("Target is in melee: disadvantage"); }
  if (mode === "melee") {
    if (!o.targetArmed) { adv++; notes.push("Target has no melee/CQB weapon: advantage"); }
    if (o.outnumber) { adv++; notes.push("Outnumbering: extra advantage"); }
  }
  if (o.stealth === "adv") { adv++; notes.push("Stealth attack: advantage"); }
  if (o.toggle === "adv") adv++;
  if (o.toggle === "dis") dis++;
  push("Other modifier", o.bonus ?? 0);

  const net = adv - dis;
  const rollMode = net >= 1 ? "adv" : net === 0 ? "normal" : net === -1 ? "dis" : "autofail";
  if (net >= 2) push("Extra advantage", 3 * (net - 1));
  if (rollMode === "autofail" && !autoMiss) autoMiss = "Two disadvantages: automatic failure";

  const exoticCrit = actor.exoticCrit && (info.typeSkills ?? []).includes("exotic") ? actor.exoticCrit : 0; // Exotic Deadliness
  if (exoticCrit) notes.push(`Exotic Deadliness: crit range +${exoticCrit} (crits on ${Math.max(2, info.critX - exoticCrit - (o.stealth === "crit" ? 4 : 0))}+).`);
  const critThreshold = Math.max(2, info.critX - exoticCrit - (o.stealth === "crit" ? 4 : 0));
  const pulls = quick ? 1 : Math.min(Math.max(1, Math.trunc(o.pulls || 1)), info.auto);
  const evasion = info.thrown && info.explosive && mode === "thrown" ? 10 : (o.evasion ?? 10);
  const pen = info.pen + (mode === "melee" && !info.finesse ? actor.meleePen ?? 0 : 0);

  return {
    skill, parts, notes, flat: parts.reduce((n, p) => n + p.value, 0),
    mode: rollMode, adv, dis, net, autoMiss, extreme, critThreshold, kindRanged: mode === "ranged",
    pulls, multishot: info.multishot, recoil: (unmounted ? 4 : 0) + (o.hands !== "onehand" ? info.recoil : mode === "melee" ? info.recoil : info.powered ? info.recoil + 2 : info.recoil * 2),
    ammoSpent: isTracked(info, mode) ? pulls * info.multishot + (overcharged ? 1 : 0) : 0, overcharged,
    evasion, pen
  };
}

/** Malfunction table: roll 1d8 + weapon Condition + Reliable. */
export function malfunctionOutcome(total) {
  if (total >= 8) return "none";
  if (total >= 4) return "minor";
  if (total >= 1) return "major";
  return "broken";
}

/**
 * Resolve a whole attack. Dice are injected: rollNat(mode) -> natural d20, rollDamage(formula, opts) -> { total, detail },
 * rollDrift() -> { direction, spaces }. All may be async.
 *
 * A natural roll at or under the jam threshold does not roll the malfunction table here: the player does that
 * with a button on the card (they may prefer to spend Luck instead). The result is `res.malfunction = { pending: true, ... }`
 * and the attack stops. If the table then says "no malfunction", the attack is run again with `resume = { nats }`,
 * which reuses the same natural rolls and skips the jam check.
 */
export async function resolveAttack({ info, mods, o, rollNat, rollDamage, rollDrift, resume = null }) {
  const res = { ammoSpent: mods.ammoSpent, slots: [], malfunction: null, dud: false, autoMiss: mods.autoMiss, drift: null, crit: false };
  if (mods.autoMiss) {
    // a thrown explosive that can't reach its target still lands somewhere
    if (o.mode === "thrown" && info.grenade) res.drift = await rollDrift();
    return res;
  }

  const adjacent = o.stealth === "adjacent"; // stealth attack from adjacent: automatic hit and crit
  const nats = [];
  for (let i = 0; i < mods.multishot; i++) nats.push(resume ? resume.nats[i] : adjacent ? null : await rollNat(mods.mode));

  if (!adjacent && !resume) {
    const lowest = Math.min(...nats);
    if (mods.kindRanged) {
      const shotsFired = mods.pulls * mods.multishot;
      const threshold = (info.unreliable || 1) + (shotsFired >= 3 ? 1 : 0);
      if (lowest <= threshold) {
        res.malfunction = { pending: true, nat: lowest, threshold, nats, bonus: (info.condition ?? 0) + (info.reliable ?? 0) };
        return res; // the attack waits for the malfunction roll
      }
    } else if (o.mode === "thrown" && info.unreliable && lowest <= info.unreliable) {
      res.dud = true;
      return res;
    }
  }

  for (let i = 0; i < mods.multishot; i++) {
    const nat = nats[i];
    const total0 = nat === null ? null : nat + mods.flat;
    const crit = adjacent || nat >= mods.critThreshold;
    const slot = { nat, total: total0, crit, shots: [] };
    let alive = true;
    for (let k = 0; k < mods.pulls; k++) {
      const total = total0 === null ? null : total0 - mods.recoil * k;
      const hit = alive && (crit || total >= mods.evasion);
      if (!hit) alive = false;
      let pen = mods.pen;
      if (mods.extreme && !crit && total !== null && total < 20) pen = Math.max(0, pen - (20 - total));
      slot.shots.push({ pull: k, total, hit, pen });
    }
    res.slots.push(slot);
  }
  res.crit = res.slots.some(s => s.crit);

  // Damage: pull by pull. Aim (damage) helps the first hit only; a crit's bonus applies to the first set of shots.
  let firstHit = true;
  for (let k = 0; k < mods.pulls; k++) {
    for (const slot of res.slots) {
      const shot = slot.shots[k];
      if (!shot.hit || !info.damage) continue;
      const aimed = firstHit && o.attackType === "quick" && o.aim === "dmg";
      const dmg = await rollDamage(info.damage, { rending: info.rending, advantage: aimed });
      shot.damage = { ...dmg, final: dmg.total };
      firstHit = false;
      if (res.crit && k === 0) {
        shot.critBonus = o.critChoice === "armor" ? "armor" : "double";
        if (shot.critBonus === "double") shot.damage.final = dmg.total * 2;
      }
    }
  }
  if (!res.slots.some(s => s.shots[0].hit) && o.mode === "thrown" && info.grenade) res.drift = await rollDrift();
  return res;
}

/** Thrown and Two-Handed weapons can't be dual wielded. */
export const canDualWield = info => !info.thrown && !info.twoHanded;

const isRanged = i => !i.melee && !i.thrown;

/**
 * The Hands option a weapon should start with in a dual wield full attack (Combat Actions: Dual Wielding).
 * Non-sidearm weapon (ranged or melee): one-handed (-8, double recoil; -3 and +2 recoil with Powered armor).
 * Ranged sidearm beside any other weapon (a sidearm, a non-sidearm or a melee weapon): -4, but only if it can fire
 * automatically (Auto 2 or more).
 * Melee sidearms carry no penalty. `others` are the other weapons being wielded.
 */
export function dualHands(info, others = []) {
  if (!info.sidearm) return "onehand"; // any weapon that isn't a sidearm, melee included
  if (!isRanged(info)) return "normal";
  // The -4 is for firing automatically, so a sidearm that can't (Auto 1) has none
  return others.length && info.auto >= 2 ? "dualauto" : "normal";
}
