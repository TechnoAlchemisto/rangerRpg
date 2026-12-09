import { splitChunks } from "../vehicles.mjs";
/** Turning catalog entries into Item data, including weapons with several fire modes / profiles. */

import { parseCapacity } from "./weapon.mjs";

export const TABLE_TYPE = {
  weapons: "weapon", unique: "weapon", ammo: "ammo", armor: "armor", shields: "shield", gear: "gear", mts: "mt", vehicles: "vehicle"
};

export const LIBRARY_KINDS = {
  weapons: { title: "Weapons", tables: ["weapons", "unique"] },
  ammo: { title: "Ammo", tables: ["ammo"] },
  armor: { title: "Armor and shields", tables: ["armor", "shields"] },
  backpack: { title: "Backpack and gear", tables: ["gear", "mts"] },
  vehicles: { title: "Vehicles", tables: ["vehicles"] }
};

const DASHES = /^-{2,}$/;
const lines = v => (v === undefined || typeof v === "number" ? [] : String(v).split("\n").map(t => t.trim()).filter(t => t && !DASHES.test(t)));
const KEEP_WHOLE = /^(description|desc|type|ld|rarity|cost.*|value.*)$/i;
const stripParen = s => s.trim().replace(/\s*\([^)]*\)\s*$/, "");

/** A weapon whose fields hold several lines (one per fire mode) becomes one profile per line. */
export function splitProfiles(fields, name) {
  let n = 1;
  for (const k of Object.keys(fields)) if (!KEEP_WHOLE.test(k)) n = Math.max(n, lines(fields[k]).length);
  if (n < 2) return [{ name, fields }];
  const names = lines(fields.Name);
  const types = String(fields.Type ?? "").split(/\n|\s+or\s+/i).map(s => s.trim()).filter(Boolean);
  return Array.from({ length: n }, (_, i) => {
    const f = {};
    for (const [k, v] of Object.entries(fields)) {
      if (/^type$/i.test(k)) { f[k] = types.length === n ? types[i] : v; continue; }
      const parts = KEEP_WHOLE.test(k) ? [] : lines(v);
      f[k] = parts.length ? parts[Math.min(i, parts.length - 1)] : v;
    }
    let label = names.length === n && new Set(names).size === n ? names[i] : "";
    if (!label) {
      const ammo = String(f["Standard Ammo"] ?? "");
      const base = names[0] ?? name;
      label = ammo && ammo !== "-" && !/^melee/i.test(ammo) ? `${base} (${stripParen(ammo)})` : `${base} (profile ${i + 1})`;
    }
    f.Name = label;
    return { name: label, fields: f };
  });
}

const baseName = n => n.split("\n")[0].replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
/** A catalog row with no load/rarity/cost that repeats the previous row's name is another mode of that weapon. */
const isContinuation = (items, i) =>
  i > 0 && items[i].load == null && items[i].rarity == null && items[i].cost == null && baseName(items[i].name) === baseName(items[i - 1].name);

/** The catalog row plus any continuation rows that belong to the same weapon. */
export function profileGroup(items, item) {
  let i = items.findIndex(x => x.id === item.id);
  if (i < 0) return [item];
  while (isContinuation(items, i)) i--;
  const group = [items[i]];
  for (let j = i + 1; j < items.length && isContinuation(items, j); j++) group.push(items[j]);
  return group;
}

/** Ids of catalog rows that add several profiles at once (the library shows "Add both"). */
export const multiModeIds = items =>
  new Set(items.flatMap((_, i) => (isContinuation(items, i) ? [items[i].id, items[i - 1].id] : [])));

import { seedFor } from "../modifiers.mjs";

const baseSystem = (table, item, over = {}) => ({
  ref: item.id, table: table.label, tableKey: table.key,
  load: item.load ?? 0, cost: item.cost ?? 0, rarity: item.rarity ?? null,
  stats: { ...item.fields }, qty: 1, note: "",
  rounds: parseCapacity(item.fields?.Capacity)?.max ?? 0, // new weapons start fully loaded
  ...over
});

/** Item creation data for one catalog entry (several Items if the weapon has several profiles). */
export function itemDocsFor(table, item) {
  const type = TABLE_TYPE[table.key];
  if (!type) return [];
  if (type === "ammo") {
    return [{ name: item.name, type, system: { ...baseSystem(table, item, { load: 0 }), container: "Loose", perRound: 0.05, current: 0, max: null, loaded: false } }];
  }
  if (type === "vehicle") {
    const f = item.fields ?? {}, w = String(f.Weapons ?? "").trim();
    return [{ name: item.name, type, system: { ...baseSystem(table, item, { load: 0 }), speed: Number(f.Speed) || 0, armorRating: Number(f["Armor Rating"]) || 0, tags: String(f.Tags ?? ""), weapons: w === "-" ? "" : w, chunks: splitChunks(f.ArmorHP) } }];
  }
  if (type === "weapon") {
    const group = profileGroup(table.items, item);
    const first = group[0];
    const profiles = group.flatMap(i => splitProfiles(i.fields, i.name).map(p => ({ item: i, p })));
    if (profiles.length >= 2) {
      const groupId = foundry.utils.randomID();
      return profiles.map(({ item: i, p }, idx) => ({
        name: p.name, type,
        system: {
          ...baseSystem(table, { ...i, fields: p.fields, load: idx ? 0 : first.load, cost: idx ? 0 : first.cost, rarity: first.rarity }),
          profile: { group: groupId, index: idx, count: profiles.length }
        }
      }));
    }
  }
  return [{ name: item.name, type, system: { ...baseSystem(table, item), ...(seedFor(item.name) ?? {}) } }];
}
