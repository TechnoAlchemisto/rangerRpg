import { RANGER } from "./module/config.mjs";
import { RangerActorData } from "./module/data/actor-ranger.mjs";
import { GearItemData, CertificationData } from "./module/data/item-models.mjs";
import { RangerSheet } from "./module/sheets/ranger-sheet.mjs";
import { RangerItemSheet } from "./module/sheets/item-sheet.mjs";
import { resolveFromMessage, defeatFromCard, announceDefeat, undoResolve } from "./module/resolve.mjs";
import { undoDamage } from "./module/take-damage.mjs";
import { rollMalfunctionFromMessage } from "./module/malfunction.mjs";

Hooks.once("init", () => {
  console.log("RANGER | Initializing system");
  CONFIG.RANGER = RANGER;

  CONFIG.Actor.dataModels = { ranger: RangerActorData };
  CONFIG.Item.dataModels = {
    weapon: GearItemData, ammo: GearItemData, armor: GearItemData, shield: GearItemData,
    gear: GearItemData, mt: GearItemData, certification: CertificationData
  };

  // GM-only creature tracker used by "Resolve" on attack cards (kept until each creature is marked defeated).
  game.settings.register("ranger", "creatures", {
    scope: "world", config: false, type: Object, default: { list: [] }
  });

  // Per player: thrown grenades are deleted from the inventory automatically instead of being flagged as used.
  game.settings.register("ranger", "autoDeleteGrenades", {
    name: "Always delete used grenades", hint: "After you throw a grenade, remove it from your inventory automatically instead of marking it Used.",
    scope: "client", config: true, type: Boolean, default: false
  });

  // Remembers the library's rarity filter on this browser (-1 = any).
  game.settings.register("ranger", "maxRarity", { scope: "client", config: false, type: Number, default: -1 });

  // Initiative is a score (Agility + Wits + bonuses), not a roll. Agility breaks ties.
  CONFIG.Combat.initiative = { formula: "@derived.initiative + @attrs.agi / 100", decimals: 2 };

  const { Actors, Items } = foundry.documents.collections;
  Actors.registerSheet("ranger", RangerSheet, { types: ["ranger"], makeDefault: true, label: "RANGER.SheetRanger" });
  Items.registerSheet("ranger", RangerItemSheet, { makeDefault: true, label: "RANGER.SheetItem" });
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
  // the Roll malfunction button on an attack card: the character's owner or the GM
  root.querySelectorAll("[data-ranger-malfunction]").forEach(b => {
    const pending = message.getFlag("ranger", "pending");
    if (pending?.rolled) { b.disabled = true; b.textContent = "Rolled"; return; }
    b.addEventListener("click", ev => { ev.preventDefault(); rollMalfunctionFromMessage(message, b); });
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
