import { RANGER } from "./module/config.mjs";
import { RangerActorData } from "./module/data/actor-ranger.mjs";
import { RangerNpcData } from "./module/data/actor-npc.mjs";
import { NpcSheet } from "./module/sheets/npc-sheet.mjs";
import { RangerVehicleData } from "./module/data/actor-vehicle.mjs";
import { VehicleSheet } from "./module/sheets/vehicle-sheet.mjs";
import { GearItemData, CertificationData, VehicleItemData } from "./module/data/item-models.mjs";
import { RangerSheet } from "./module/sheets/ranger-sheet.mjs";
import { RangerItemSheet } from "./module/sheets/item-sheet.mjs";
import { resolveFromMessage, defeatFromCard, announceDefeat, undoResolve } from "./module/resolve.mjs";
import { undoDamage } from "./module/take-damage.mjs";
import { entryFromUpdate, pushEntry } from "./module/damage-log.mjs";
import { OPTIONS } from "./module/options.mjs";
import { armorUpdate, shieldUpdate } from "./module/equip.mjs";
import { isWornCert } from "./module/modifiers.mjs";
import { applyNpcHit, assignNpcTarget, wasApplied } from "./module/npc-attack.mjs";
import { buildGear, onGearAdded } from "./module/npc-gear.mjs";
import { rollMalfunctionFromMessage } from "./module/malfunction.mjs";
import { rollComplicationFromMessage } from "./module/vehicle-actions.mjs";
import { COMPLICATIONS } from "./module/vehicles.mjs";
import { rerollDamageWithLuck, rerollWithLuck, rollDriftDamage } from "./module/attack-roll.mjs";

Hooks.once("init", () => {
  console.log("RANGER | Initializing system");
  CONFIG.RANGER = RANGER;

  CONFIG.Actor.dataModels = { ranger: RangerActorData, npc: RangerNpcData, vehicle: RangerVehicleData };
  CONFIG.Item.dataModels = {
    weapon: GearItemData, ammo: GearItemData, armor: GearItemData, shield: GearItemData,
    gear: GearItemData, mt: GearItemData, vehicle: VehicleItemData, certification: CertificationData
  };

  // GM-only creature tracker used by "Resolve" on attack cards (kept until each creature is marked defeated).
  game.settings.register("ranger", "creatures", {
    scope: "world", config: false, type: Object, default: { list: [] }
  });

  // Remembers the library's rarity filter on this browser (-1 = any).

  // Optional rules for the whole game (switched in Debug settings by the GM). Changing one refreshes every character.
  const refresh = () => { for (const a of game.actors ?? []) { a.reset?.(); if (a.sheet?.rendered) a.sheet.render(); } };
  for (const k of Object.keys(OPTIONS)) game.settings.register("ranger", k, { scope: "world", config: false, type: Boolean, default: false, onChange: refresh });

  // Initiative is a score (Agility + Wits + bonuses), not a roll. Agility breaks ties.
  CONFIG.Combat.initiative = { formula: "@derived.initiative + @attrs.agi / 100", decimals: 2 };

  const { Actors, Items } = foundry.documents.collections;
  Actors.registerSheet("ranger", RangerSheet, { types: ["ranger"], makeDefault: true, label: "RANGER.SheetRanger" });
  Actors.registerSheet("ranger", NpcSheet, { types: ["npc"], makeDefault: true, label: "RANGER.SheetNpc" });
  Actors.registerSheet("ranger", VehicleSheet, { types: ["vehicle"], makeDefault: true, label: "RANGER.SheetVehicle" });
  Items.registerSheet("ranger", RangerItemSheet, { makeDefault: true, label: "RANGER.SheetItem" });
});

// Gear given to an NPC joins the loadout in use (weapons start loaded). NPCs made from a compendium entry that names catalog gear get it built.
// Bringing HP back above 0 by hand ends Critical Condition
Hooks.on("preUpdateActor", (actor, changes, options) => {
  const hp = foundry.utils.getProperty(changes, "system.health.hp.value");
  if (actor.type !== "ranger") return;
  // the damage log: damage taken, undone hits and hand edits record themselves on the sheet
  if (options?.rangerLog) {
    const entry = entryFromUpdate(actor.system.health, changes, options.rangerLog);
    if (entry) foundry.utils.setProperty(changes, "flags.ranger.damageLog", pushEntry(actor.getFlag("ranger", "damageLog"), entry));
  }
  if (actor.system.critical && Number.isFinite(hp) && hp > 0) foundry.utils.setProperty(changes, "system.critical", false);
  // a dead character is revived by getting HP back or by their Wounds dropping under the maximum again
  const wounds = foundry.utils.getProperty(changes, "system.health.wounds");
  if (actor.system.dead && ((Number.isFinite(hp) && hp > 0) || (Number.isFinite(wounds) && wounds < actor.system.derived.maxWounds))) foundry.utils.setProperty(changes, "system.dead", false);
});

Hooks.on("createItem", (item, options, userId) => {
  const actor = item.parent;
  if (userId !== game.user.id || actor?.type !== "npc" || actor.getFlag("ranger", "gearPlan")) return;
  onGearAdded(actor, item);
});
// Armor Improvements and Shield Harmonics change what worn armor and shields give, so they are re-worked when added or removed
const refreshWornCert = async item => {
  const actor = item.parent;
  if (actor?.type !== "ranger" || item.type !== "certification" || !isWornCert(item.name)) return;
  const h = actor.system.health;
  await actor.update({ ...armorUpdate(actor, { keep: { hp: h.armorHp.value, uses: h.ablative?.value ?? 0 } }), ...shieldUpdate(actor, { keep: h.shieldHp.value, keepUses: h.shieldAblative?.value ?? 0 }) });
};
Hooks.on("createItem", (item, options, userId) => { if (userId === game.user.id) refreshWornCert(item); });
Hooks.on("deleteItem", (item, options, userId) => { if (userId === game.user.id) refreshWornCert(item); });
Hooks.on("createActor", (actor, options, userId) => {
  if (userId === game.user.id && actor.type === "npc" && actor.getFlag("ranger", "gearPlan")) buildGear(actor);
});

/** Attack cards carry GM-only controls. Players never see them; the GM gets working buttons. */
Hooks.on("renderChatMessageHTML", (message, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  // the Undo button on a Take Damage card works for the character's owner and the GM
  root.querySelectorAll("[data-ranger-undo]").forEach(b => {
    if (message.getFlag("ranger", "damage")?.undone) { b.disabled = true; b.textContent = "Undone"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); undoDamage(message, b); });
  });
  // the Apply Damage button on an NPC attack card: the GM, or whoever owns the target's sheet
  root.querySelectorAll("[data-ranger-apply]").forEach(b => {
    if (wasApplied(message)) { b.disabled = true; b.textContent = "Applied"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); applyNpcHit(message, b); });
  });
  // Assign target on an NPC attack rolled with nobody picked: GM only
  root.querySelectorAll("[data-ranger-assign]").forEach(b => {
    if (!game.user.isGM) { b.remove(); return; }
    b.addEventListener("click", ev => { ev.preventDefault(); assignNpcTarget(message, b); });
  });
  // the Roll malfunction button on an attack card: the character's owner or the GM
  root.querySelectorAll("[data-ranger-malfunction]").forEach(b => {
    const pending = message.getFlag("ranger", "pending");
    if (pending?.rolled) { b.disabled = true; b.textContent = "Rolled"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); rollMalfunctionFromMessage(message, b); });
  });
  // the Roll complication buttons on a vehicle damage card: the vehicle's owner or the GM
  root.querySelectorAll("[data-ranger-vcomp]").forEach(b => {
    const done = message.getFlag("ranger", "vehicle")?.done?.[b.dataset.event];
    if (done) { b.disabled = true; b.textContent = `Rolled ${done.roll} on the d4: ${COMPLICATIONS[done.key]?.label ?? ""}`; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); rollComplicationFromMessage(message, b); });
  });
  // the Reroll with Luck button on a missed attack: only the player who rolled it
  root.querySelectorAll("[data-ranger-reroll]").forEach(b => {
    const rr = message.getFlag("ranger", "reroll");
    if (!rr || rr.used) { b.disabled = true; b.textContent = "Rerolled"; return; }
    if (rr.user !== game.user.id) { b.disabled = true; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); rerollWithLuck(message, b); });
  });
  // the ⟳ beside a hit's damage: reroll just that damage with Luck, only for the player who made the attack
  root.querySelectorAll("[data-ranger-reroll-damage]").forEach(b => {
    const data = message.getFlag("ranger", "attack");
    const n = Number(b.dataset.shot), shot = data?.shots?.find(s => s.n === n);
    const done = !shot || shot.rerolled || (message.getFlag("ranger", "applied") ?? {})[n];
    if (done || data.user !== game.user.id) { b.disabled = true; if (shot?.rerolled) b.textContent = "Rerolled"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); rerollDamageWithLuck(message, n, b); });
  });
  // a grenade that drifted still explodes: the Roll explosion damage button
  root.querySelectorAll("[data-ranger-drift-damage]").forEach(b => {
    if (message.getFlag("ranger", "drift")?.rolled) { b.disabled = true; b.textContent = "Rolled"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); rollDriftDamage(message, b); });
  });
  if (!game.user.isGM) { root.querySelectorAll(".gm-only").forEach(el => el.remove()); return; }
  root.querySelector("[data-ranger-resolve]")?.addEventListener("click", ev => { ev.preventDefault(); resolveFromMessage(message); });
  root.querySelectorAll("[data-ranger-announce]").forEach(b => {
    if (message.getFlag("ranger", "announced")) { b.disabled = true; b.textContent = "Announced"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); announceDefeat(b.dataset.name, message, b); });
  });
  root.querySelectorAll("[data-ranger-undo-resolve]").forEach(b => {
    if (message.getFlag("ranger", "resolve")?.undone) {
      b.disabled = true; b.textContent = "Undone";
      root.querySelectorAll("[data-ranger-defeat]").forEach(d => { d.disabled = true; });
      return;
    }
    b.addEventListener("click", ev => { ev.preventDefault(); undoResolve(message, b); });
  });
  root.querySelectorAll("[data-ranger-defeat]").forEach(b => b.addEventListener("click", ev => { ev.preventDefault(); defeatFromCard(b.dataset.rangerDefeat, b); }));
});
