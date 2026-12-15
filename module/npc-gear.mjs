/** NPC gear from the catalog: weapons, armor, shields and ammo as real items, grouped into loadouts. Foundry glue. */
import { armorUpdate, shieldUpdate } from "./equip.mjs";
import { gearIds, loadoutUpdate, blankLoadout, activeLoadout } from "./npc.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
import { getCatalog } from "./gear/catalog.mjs";
import { itemDocsFor } from "./gear/profiles.mjs";

const GEAR_TYPES = ["weapon", "armor", "shield"];

/**
 * Put a loadout on the NPC: its inline armor and shield numbers, then, if the loadout holds armor or shield items,
 * those are worn (and everything else taken off) and their numbers replace the inline ones.
 */
export async function activateLoadout(actor, loadout) {
  await actor.update(loadoutUpdate(loadout));
  const ids = gearIds(loadout);
  const armors = actor.items.filter(i => i.type === "armor"), shields = actor.items.filter(i => i.type === "shield");
  const changes = [...armors, ...shields].filter(i => !!i.system.equipped !== ids.has(i.id)).map(i => ({ _id: i.id, "system.equipped": ids.has(i.id) }));
  if (changes.length) await actor.updateEmbeddedDocuments("Item", changes);
  if (armors.some(i => ids.has(i.id))) await actor.update(armorUpdate(actor));
  if (shields.some(i => ids.has(i.id))) await actor.update(shieldUpdate(actor));
}

/** Weapons in the active loadout, as the sheet and the attack prompt see them. */
export const loadoutWeapons = actor => {
  const ids = gearIds(activeLoadout(actor.system));
  return actor.items.filter(i => i.type === "weapon" && ids.has(i.id));
};

/**
 * Loadout changes for one NPC run one after another. A weapon with several profiles creates several items at once, and each
 * one asks to join the loadout; run side by side they all read the same loadout list and the last write won (one profile
 * missing, or a second blank loadout created).
 */
const queues = new Map();
const inTurn = (actor, fn) => {
  const run = (queues.get(actor.id) ?? Promise.resolve()).catch(() => {}).then(fn);
  queues.set(actor.id, run);
  run.finally(() => { if (queues.get(actor.id) === run) queues.delete(actor.id); }).catch(() => {});
  return run;
};

/** Add (or remove) an item from the active loadout's gear, creating the loadout if the NPC has none yet. */
export const setInLoadout = (actor, itemId, on, loadoutId = null) => inTurn(actor, () => setInLoadoutNow(actor, itemId, on, loadoutId));

async function setInLoadoutNow(actor, itemId, on, loadoutId) {
  const list = foundry.utils.deepClone(actor.system.loadouts ?? []);
  if (!list.length) list.push({ ...blankLoadout(foundry.utils.randomID(), foundry.utils.randomID()), attacks: [] });
  const l = list.find(x => x.id === (loadoutId ?? actor.system.activeLoadout)) ?? list[0];
  const gear = new Set(l.gear ?? []);
  on ? gear.add(itemId) : gear.delete(itemId);
  l.gear = [...gear];
  await actor.update({ "system.loadouts": list, ...(actor.system.activeLoadout ? {} : { "system.activeLoadout": l.id }) });
  const item = actor.items.get(itemId);
  if (item && ["armor", "shield"].includes(item.type)) await activateLoadout(actor, l);
}

/** A weapon that has just been given to an NPC starts loaded and is part of the loadout in use. */
export function onGearAdded(actor, item) {
  if (!GEAR_TYPES.includes(item.type)) return;
  return inTurn(actor, async () => {
    if (item.type === "weapon") {
      const cap = weaponInfo(item).capMax;
      if (cap > 0 && !item.system.rounds) await item.update({ "system.rounds": cap });
    }
    await setInLoadoutNow(actor, item.id, true, null);
  });
}

/** The ammo stacks and loose weapons: refilled by the sheet's Restore button. */
export const restoreGear = actor => {
  const updates = actor.items.filter(i => i.type === "weapon").map(i => ({ item: i, cap: weaponInfo(i).capMax })).filter(x => x.cap > 0).map(x => ({ _id: x.item.id, "system.rounds": x.cap }));
  return updates.length ? actor.updateEmbeddedDocuments("Item", updates) : null;
};

/**
 * A compendium NPC can name catalog gear instead of carrying item copies:
 *   flags.ranger.gearPlan = { items: [{ key, id: "weapons:six-six-compact", npcHit: 6 }], loadouts: { "<loadout id>": ["key", ...] } }
 * When such an actor is created in a world, the items are made from the catalog and the loadouts are wired up.
 */
export async function buildGear(actor) {
  const plan = actor.getFlag("ranger", "gearPlan");
  if (!plan?.items?.length) return;
  const catalog = await getCatalog();
  const made = {}; // key -> ids of the items made for it
  const docs = [], keys = [];
  for (const p of plan.items) {
    const entry = catalog.findItem(p.id), table = catalog.table(String(p.id).split(":")[0]);
    if (!entry || !table) { console.warn(`RANGER | gear plan item not found in the catalog: ${p.id}`); continue; }
    for (const d of itemDocsFor(table, entry)) { docs.push({ ...d, system: { ...d.system, ...(p.npcHit != null ? { npcHit: p.npcHit } : {}), ...(p.rounds != null ? { rounds: p.rounds } : {}) } }); keys.push(p.key); }
  }
  const created = docs.length ? await actor.createEmbeddedDocuments("Item", docs) : [];
  created.forEach((it, i) => (made[keys[i]] ??= []).push(it.id));
  // weapons start loaded
  const loaded = created.filter(i => i.type === "weapon" && !i.system.rounds).map(i => ({ _id: i.id, "system.rounds": weaponInfo(i).capMax || 0 })).filter(u => u["system.rounds"] > 0);
  if (loaded.length) await actor.updateEmbeddedDocuments("Item", loaded);
  const loadouts = foundry.utils.deepClone(actor.system.loadouts ?? []);
  for (const l of loadouts) l.gear = [...new Set([...(l.gear ?? []), ...(plan.loadouts?.[l.id] ?? []).flatMap(k => made[k] ?? [])])];
  await actor.update({ "system.loadouts": loadouts });
  await actor.unsetFlag("ranger", "gearPlan");
  const active = loadouts.find(l => l.id === actor.system.activeLoadout) ?? loadouts[0];
  if (active) await activateLoadout(actor, active);
}
