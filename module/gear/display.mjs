import { weaponInfo } from "./weapon.mjs";
import { reloadHint } from "../reload.mjs";
import { compatibleStacks, standardAmmoName } from "../ammo.mjs";

/** Turns Items into plain rows for the sheet templates. */

const HIDDEN = new Set(["name", "vehicle name", "ammo class", "ammo type", "ld", "load", "cost", "cost / u", "value (in park)"]);
const money2 = n => Math.round(n * 100) / 100;

/** Tag chips with their rules text, from whatever "Tags" column the item has. */
export function tagList(stats, catalog) {
  const key = Object.keys(stats ?? {}).find(k => /tags/i.test(k));
  return String(key ? stats[key] ?? "" : "")
    .split(/[,\n]/).map(s => s.trim())
    .filter(s => s && !/^-+$/.test(s) && !/^see weapon$/i.test(s))
    .map(name => ({ name, effect: catalog.tagEffect(name) }));
}

/** Stat name/value pairs worth showing (everything except names, load, cost, tags, description). */
export function statRows(stats) {
  return Object.entries(stats ?? {})
    .filter(([k, v]) => !HIDDEN.has(k.toLowerCase()) && !/tags/i.test(k) && !/^desc/i.test(k) && v !== "" && v != null)
    .map(([name, value]) => ({ name, value: String(value) }));
}

export function descOf(stats, fallback = "") {
  const key = Object.keys(stats ?? {}).find(k => /^desc/i.test(k));
  return key ? String(stats[key]) : fallback;
}

/** ctx: { ammoClasses: Set of ammo classes the catalog has, items: the actor's Items } so weapons can see their ammo stacks. */
export function gearRow(item, catalog, ctx = {}) {
  const s = item.system;
  const stats = statRows(s.stats), tags = tagList(s.stats, catalog), desc = descOf(s.stats, s.description);
  const p = s.profile;
  let weapon = {};
  if (item.type === "weapon") {
    const info = weaponInfo(item);
    const meleeOnly = info.melee && !info.thrown;
    const capEditable = !s.ref && !meleeOnly;
    const tracked = !!(info.ammoClass && ctx.ammoClasses?.has(info.ammoClass));
    const available = tracked ? compatibleStacks(ctx.items ?? [], info.ammoClass).reduce((n, i) => n + (i.system.current ?? 0), 0) : null;
    const loadedName = s.loadedAmmo?.name ?? (tracked ? standardAmmoName(s.stats) : "");
    weapon = {
      isWeapon: true, broken: s.broken,
      hasRounds: capEditable || (!meleeOnly && info.capMax != null),
      capEditable, rounds: s.rounds, capMax: info.capMax, capType: info.capType,
      canReload: !meleeOnly && info.capMax != null && !s.broken,
      reloadDisabled: info.capMax != null && (s.rounds >= info.capMax || (tracked && !available)),
      reloadHint: tracked && !available ? `No ${info.ammoClass} ammo in your Ammo section` : reloadHint(info) + (tracked ? `. Uses ${info.ammoClass} ammo (${available} in stacks)` : ""),
      ammoTracked: tracked, canUnload: tracked && s.rounds > 0, noAmmo: tracked && !available, ammoClass: info.ammoClass,
      loadedAmmo: tracked && loadedName ? { name: loadedName, changes: info.ammo?.changes ?? false, effects: (info.ammo?.effects ?? []).join(", ") } : null,
      reloading: info.longReload > 1 && info.reloadProgress > 0,
      reloadProgress: info.reloadProgress, reloadNeed: info.longReload,
      reloadPct: info.longReload > 1 ? Math.min(100, Math.round((100 * info.reloadProgress) / info.longReload)) : 0
    };
  }
  return {
    ...weapon,
    id: item.id, name: item.name, tableLabel: s.table || "Custom",
    profile: p ? { index: p.index + 1, count: p.count } : null,
    isSub: !!p && p.index > 0,
    qty: s.qty, load: s.load, cost: s.cost, bought: s.bought, note: s.note,
    stats, tags, desc, hasDetail: !!(stats.length || tags.length || desc)
  };
}

export function ammoRow(item, catalog) {
  const s = item.system;
  const mods = ["Accuracy", "Recoil", "Range", "Damage", "Penetration"]
    .map(n => [n, s.stats?.[n]])
    .filter(([, v]) => v !== undefined && String(v).trim() !== "" && String(v).trim() !== "-")
    .map(([name, v]) => ({ name, value: typeof v === "number" && v > 0 ? `+${v}` : String(v) }));
  const tags = tagList(s.stats, catalog), desc = descOf(s.stats, s.description);
  return {
    id: item.id, name: item.name, container: s.container, perRound: s.perRound, current: s.current, max: s.max,
    loaded: s.loaded, load: money2(s.perRound * s.current), cost: s.cost, bought: s.bought,
    mods, tags, desc, standard: !mods.length && !tags.length, hasDetail: true
  };
}
