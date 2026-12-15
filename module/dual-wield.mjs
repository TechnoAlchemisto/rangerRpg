import { weaponInfo } from "./gear/weapon.mjs";
import { canDualWield, dualHands } from "./attack.mjs";
import { debugOf, rollWeaponAttack } from "./attack-roll.mjs";
import { npcAttack } from "./npc-attack.mjs";
import { loadoutWeapons } from "./npc-gear.mjs";

const MAX_DUAL = 2;

/** Weapons currently marked as dual wielded (first fire mode of each weapon only). */
export const flagged = actor => (actor.type === "npc" ? loadoutWeapons(actor) : actor.items.filter(i => i.type === "weapon"))
  .filter(i => i.system.dualWield && !(i.system.profile?.index > 0)); // an NPC wields what is in its loadout

/** Mark or unmark a weapon. Only two at a time unless the debug option lifts the limit. Returns false if it was refused. */
export async function setDualWield(actor, item, on) {
  if (!on) { await item.update({ "system.dualWield": false }); return true; }
  const info = weaponInfo(item);
  if (!canDualWield(info)) { ui.notifications.warn(`${item.name} is a ${info.twoHanded ? "Two-Handed" : "Thrown"} weapon and can't be dual wielded.`); return false; }
  const others = flagged(actor).filter(i => i.id !== item.id);
  if (others.length >= MAX_DUAL && !debugOf(actor).ignoreDualLimit) {
    ui.notifications.warn(`Only two weapons can be dual wielded at a time. Untick ${others.map(i => i.name).join(" or ")} first.`);
    return false;
  }
  // A weapon that isn't a sidearm is awkward in one hand: make the player confirm (Powered armor takes the sting out of it)
  if (!info.sidearm && !actor.system?.powered) {
    const go = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Dual wield" },
      content: "<p>This weapon is not a sidearm, and has severe penalties for being used with one hand.</p>",
      yes: { label: "Dual wield anyway" }, no: { label: "Cancel" },
      rejectClose: false
    });
    if (!go) return false;
  }
  await item.update({ "system.dualWield": true });
  return true;
}

/** Full attack with every dual wielded weapon: one attack dialog per weapon, hands pre-set from the dual wielding rules. */
export async function dualWieldAttack(actor) {
  let weapons = flagged(actor);
  if (!debugOf(actor).ignoreDualLimit) weapons = weapons.slice(0, MAX_DUAL);
  if (weapons.length < 2) return ui.notifications.warn("Mark two weapons as dual wielded first.");
  const infos = weapons.map(w => weaponInfo(w));
  for (let i = 0; i < weapons.length; i++) {
    const hands = dualHands(infos[i], infos.filter((_, j) => j !== i));
    const dual = { label: `${i + 1} of ${weapons.length}`, hands };
    const done = actor.type === "npc" ? await npcAttack(actor, weapons[i].id, { dual }) : await rollWeaponAttack(actor, weapons[i], { dual });
    if (done !== true) return; // cancelled or couldn't fire: stop here
  }
}
