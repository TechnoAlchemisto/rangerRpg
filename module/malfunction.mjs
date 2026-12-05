import { malfunctionOutcome } from "./attack.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
import { resumeAttack } from "./attack-roll.mjs";
import { esc } from "./util.mjs";

/** A weapon whose Condition would drop to this or lower is broken, and a broken weapon sits at exactly this. */
export const BROKEN_AT = -3;
/** Condition a repaired weapon comes back with. */
export const REPAIRED_TO = -2;

const ACTION = { minor: "Half Action", major: "Full Action" };
export const jamLabel = jam => (jam === "major" ? "Major" : "Minor");

/**
 * What a malfunction roll does to the weapon. Pure.
 *  8+      none: nothing happens.
 *  4-7     minor jam: Condition -1, needs a Half Action to clear.
 *  1-3     major jam: Condition -1, needs a Full Action to clear.
 *  0 or less: broken until repaired.
 * A jam that takes Condition to -3 or lower breaks the weapon instead.
 */
export function planMalfunction({ total, condition }) {
  const outcome = malfunctionOutcome(total);
  if (outcome === "none") return { outcome, condition, jam: "", broken: false, lowered: false };
  if (outcome === "broken") return { outcome, condition: BROKEN_AT, jam: "", broken: true, brokenBy: "roll", lowered: condition !== BROKEN_AT };
  const next = condition - 1;
  if (next <= BROKEN_AT) return { outcome, condition: BROKEN_AT, jam: "", broken: true, brokenBy: "condition", lowered: true };
  return { outcome, condition: next, jam: outcome, broken: false, lowered: true };
}

const signed = n => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/** The "Roll malfunction" button on an attack card. */
export async function rollMalfunctionFromMessage(message, button) {
  const p = message.getFlag("ranger", "pending");
  if (!p || p.rolled) return;
  const actor = game.actors.get(p.actor);
  const item = actor?.items.get(p.item);
  if (!actor || !item) return ui.notifications.warn("That weapon or character can't be found any more.");
  if (!game.user.isGM && !actor.isOwner) return;

  // Mark it first so a double click can't roll twice
  await message.setFlag("ranger", "pending", { ...p, rolled: true });
  if (button) { button.disabled = true; button.textContent = "Rolled"; }

  const info = weaponInfo(item, { body: actor.system.attrs.body, powered: !!actor.system.powered });
  const bonus = info.condition + info.reliable;
  const roll = await new Roll(`1d8 ${bonus < 0 ? "-" : "+"} ${Math.abs(bonus)}`).evaluate();
  let plan = planMalfunction({ total: roll.total, condition: info.condition });
  // Well Maintained negates one malfunction, then wears off
  const negated = plan.outcome !== "none" && !!item.system.wellMaintained;
  if (negated) {
    await item.update({ "system.wellMaintained": false });
    plan = planMalfunction({ total: 99, condition: info.condition });
  }

  const update = {};
  if (plan.lowered) update["system.condition"] = plan.condition;
  if (plan.broken) { update["system.broken"] = true; update["system.jam"] = ""; }
  else if (plan.jam) update["system.jam"] = plan.jam;
  if (Object.keys(update).length) await item.update(update);

  const parts = [`1d8 ${signed(info.condition)} Condition${info.reliable ? ` ${signed(info.reliable)} Reliable` : ""}`];
  let text;
  if (negated) text = `<strong>Well Maintained:</strong> the malfunction is negated and the attack goes ahead. The weapon is no longer Well Maintained.`;
  else if (plan.outcome === "none") text = "No malfunction (8+). The attack goes ahead.";
  else if (plan.outcome === "broken") text = `<strong>Broken.</strong> The roll is 0 or less, so the weapon can't be used again until it is repaired outside of combat. Condition is now ${plan.condition}.`;
  else {
    const what = plan.outcome === "minor" ? `Minor malfunction: spend a Half Action to clear it before firing again.` : `Major malfunction: spend a Full Action to clear it before firing again.`;
    text = `<strong>${esc(what)}</strong> All the ammo intended for this attack is lost. Condition lowered from ${info.condition} to ${plan.condition}.`;
    if (plan.broken) text += ` Condition is ${plan.condition}, so the weapon is <strong>Broken (needs repair)</strong>.`;
  }
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="ranger-attack-card"><header><strong>${esc(item.name)}</strong><span>Malfunction roll</span></header><p class="tohit">${esc(parts.join(" "))} = <strong>${roll.total}</strong></p><p class="banner ${plan.outcome === "none" ? "note" : "bad"}">${text}</p></div>`,
    rolls: [roll]
  });
  if (plan.outcome === "none" || negated) await resumeAttack(actor, item, { ...p, rolled: true });
}

/** "Resolve Minor / Major Malfunction" on a jammed weapon's row: say what it cost and clear the jam. */
export async function resolveJam(actor, item) {
  const jam = item.system.jam;
  if (!jam) return;
  await item.update({ "system.jam": "" });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><strong>${esc(actor.name)}</strong> spends a ${ACTION[jam]} to clear the ${jam} malfunction on <em>${esc(item.name)}</em>. It can fire again.</p>`
  });
}

/** Repairs happen outside of combat; this clears Broken and brings Condition to -2. */
export async function markRepaired(actor, item) {
  await item.update({ "system.broken": false, "system.jam": "", "system.condition": REPAIRED_TO });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><strong>${esc(actor.name)}</strong> repairs <em>${esc(item.name)}</em>. Condition is now ${REPAIRED_TO}.</p>`
  });
}
