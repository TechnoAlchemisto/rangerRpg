import { RANGER } from "./module/config.mjs";
import { RangerActorData } from "./module/data/actor-ranger.mjs";
import { GearData, WeaponData, ArmorData, ShieldData, CertificationData } from "./module/data/item-models.mjs";
import { RangerSheet } from "./module/sheets/ranger-sheet.mjs";
import { RangerItemSheet } from "./module/sheets/item-sheet.mjs";

Hooks.once("init", () => {
  console.log("RANGER | Initializing system");
  CONFIG.RANGER = RANGER;

  CONFIG.Actor.dataModels = { ranger: RangerActorData };
  CONFIG.Item.dataModels = {
    weapon: WeaponData, ammo: GearData, attachment: GearData, armor: ArmorData,
    shield: ShieldData, gear: GearData, mt: GearData, certification: CertificationData
  };

  // Initiative is a score (Agility + Wits + bonuses), not a roll. Agility breaks ties.
  CONFIG.Combat.initiative = { formula: "@derived.initiative + @attrs.agi / 100", decimals: 2 };

  const { Actors, Items } = foundry.documents.collections;
  Actors.registerSheet("ranger", RangerSheet, { types: ["ranger"], makeDefault: true, label: "RANGER.SheetRanger" });
  Items.registerSheet("ranger", RangerItemSheet, { makeDefault: true, label: "RANGER.SheetItem" });
});
