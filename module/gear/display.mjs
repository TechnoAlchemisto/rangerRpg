import { isBlastPoncho } from "../poncho.mjs";
import { modEquippable, modifierChips, dropModifierTags, effectiveModifiers, SLOTS } from "../modifiers.mjs";
import { weaponInfo } from "./weapon.mjs";
import { conditionOf, isBroken } from "./condition.mjs";
import { reloadHint } from "../reload.mjs";
import { ammoClassesIn, compatibleStacks, standardAmmoName } from "../ammo.mjs";
import { canDualWield } from "../attack.mjs";
import { attachmentCost, attachmentLoad, attachmentRarity, baseName, checkFitted, codeOf, describeEffect, isLooseAttachment, parseEffect, toNum, weaponFacts } from "../attachments.mjs";
import { profileGroup } from "./profiles.mjs";

/** Turns Items into plain rows for the sheet templates. */

const HIDDEN = new Set(["name", "vehicle name", "ammo class", "ammo type", "ld", "load", "cost", "cost / u", "value (in park)"]);
const money2 = n => Math.round(n * 100) / 100;

/** Tag chips with their rules text, from whatever "Tags" column the item has. */
/** "Shock 14" + "...a DC X body check" -> "...a DC 14 body check". */
export function withValue(name, effect) {
  const n = String(name).match(/(\d+)/)?.[1];
  return n ? String(effect ?? "").replace(/\bX\b/g, n) : effect;
}

export function tagList(stats, catalog) {
  const key = Object.keys(stats ?? {}).find(k => /tags/i.test(k));
  return String(key ? stats[key] ?? "" : "")
    .split(/[,\n]/).map(s => s.trim())
    .filter(s => s && !/^-+$/.test(s) && !/^see weapon$/i.test(s))
    .map(name => ({ name, effect: withValue(name, catalog.tagEffect(name)) }));
}

/** Stat name/value pairs worth showing (everything except names, load, cost, tags, description). */
export function statRows(stats) {
  return Object.entries(stats ?? {})
    .filter(([k, v]) => !HIDDEN.has(k.toLowerCase()) && !(/^condition$/i.test(k.trim()) && /^[\s\-–—0]*$/.test(String(v))) && // a default Condition (0 or blank) is just noise: players track the live value in the Condition field
       !/tags/i.test(k) && !/^desc/i.test(k) && v !== "" && v != null)
    .map(([name, value]) => ({
      name, value: String(value).replace(/\s*\n\s*-{3,}\s*\n\s*/g, " / "), // legacy multi-profile text: no row of dashes
      minor: /^(rarity|type|condition)$/i.test(name.trim()), // shown smaller: the combat numbers stand out
      wide: /^standard ammo$/i.test(name.trim()) || String(value).length > 26 // long values get their own line
    }));
}

export function descOf(stats, fallback = "") {
  const key = Object.keys(stats ?? {}).find(k => /^desc/i.test(k));
  return key ? String(stats[key]) : fallback;
}

/**
 * The shared context for rendering a sheet's rows: build it ONCE per render and pass it to every gearRow, so rows don't
 * each copy the item list or recount ammo. Ammo totals per class and the dual wield count are worked out on first use.
 */
export function gearContext(actor, catalog, { simpleAmmo = false } = {}) {
  const items = [...actor.items];
  const ammoClasses = ammoClassesIn(catalog.table("ammo"));
  const avail = new Map();
  let dualFlagged = null;
  return {
    ammoClasses, items, simpleAmmo,
    ammoAvailable: cls => { if (!avail.has(cls)) avail.set(cls, compatibleStacks(items, cls).reduce((n, i) => n + (i.system.current ?? 0), 0)); return avail.get(cls); },
    dualFlagged: () => dualFlagged ??= items.filter(i => i.type === "weapon" && i.system.dualWield && !(i.system.profile?.index > 0)).length
  };
}

/** ctx: from gearContext (or { ammoClasses: Set of ammo classes the catalog has, items: the actor's Items } so weapons can see their ammo stacks. */
export function gearRow(item, catalog, ctx = {}) {
  const s = item.system;
  let stats = statRows(s.stats), tags = dropModifierTags(tagList(s.stats, catalog), effectiveModifiers(item));
  const desc = descOf(s.stats, s.description);
  const p = s.profile;
  let weapon = {}, info = null;
  if (item.type === "weapon") {
    info = weaponInfo(item);
    if (info.attachments.count) { stats = statRows(info.stats); tags = dropModifierTags(tagList(info.stats, catalog), effectiveModifiers(item)); } // show the weapon as fitted
    const meleeOnly = info.melee && !info.thrown;
    const capEditable = !s.ref && !meleeOnly;
    const hasClass = !!(info.ammoClass && ctx.ammoClasses?.has(info.ammoClass));
    const tracked = hasClass && !ctx.simpleAmmo; // Simple Ammo: stacks are not counted down
    const available = tracked ? (ctx.ammoAvailable ? ctx.ammoAvailable(info.ammoClass) : compatibleStacks(ctx.items ?? [], info.ammoClass).reduce((n, i) => n + (i.system.current ?? 0), 0)) : null;
    const loadedName = s.loadedAmmo?.name ?? (tracked ? standardAmmoName(s.stats) : "");
    weapon = {
      isWeapon: true, broken: isBroken(item), jam: isBroken(item) ? "" : (s.jam || ""), jamLabel: s.jam === "major" ? "Major" : "Minor", jamAction: s.jam === "major" ? "Full Action" : "Half Action", condition: conditionOf(item), wellMaintained: !!s.wellMaintained, mounted: !!s.mounted, canMount: info.superheavy && !info.melee, isGrenade: info.grenade, depleted: info.grenade && Math.trunc(s.qty ?? 0) <= 0, canMaintain: !(info.melee || info.thrown),
      hasRounds: capEditable || (!meleeOnly && info.capMax != null),
      capEditable, rounds: s.rounds, capMax: info.capMax, capType: info.capType,
      canReload: !meleeOnly && info.capMax != null && !isBroken(item),
      reloadDisabled: info.capMax != null && (s.rounds >= info.capMax || (tracked && !available)),
      reloadHint: tracked && !available ? `No ${info.ammoClass} ammo in your Ammo section` : reloadHint(info) + (tracked ? `. Uses ${info.ammoClass} ammo (${available} in stacks)` : ""),
      ammoTracked: tracked, canUnload: tracked && s.rounds > 0, noAmmo: tracked && !available, ammoClass: info.ammoClass,
      loadedAmmo: hasClass && loadedName ? { name: loadedName, changes: info.ammo?.changes ?? false, effects: (info.ammo?.effects ?? []).join(", ") } : null,
      reloading: info.longReload > 1 && info.reloadProgress > 0,
      reloadProgress: info.reloadProgress, reloadNeed: info.longReload,
      reloadPct: info.longReload > 1 ? Math.min(100, Math.round((100 * info.reloadProgress) / info.longReload)) : 0
    };
  }
  return {
    ...weapon,
    ...(item.type === "weapon" ? { attach: attachmentRows(item, ctx.items), dual: { can: !(p?.index > 0) && canDualWield(info), on: !!s.dualWield && !(p?.index > 0), ready: !!s.dualWield && !(p?.index > 0) && (ctx.dualFlagged ? ctx.dualFlagged() : (ctx.items ?? []).filter(i => i.type === "weapon" && i.system.dualWield && !(i.system.profile?.index > 0)).length) >= 2 } } : {}),
    canFitAttachment: isLooseAttachment(item),
    canEquip: item.type === "armor" || item.type === "shield" || modEquippable(item), equipped: !!s.equipped,
    modChips: modifierChips(effectiveModifiers(item)), spent: !!s.spent && isBlastPoncho(item), modSlotLabel: s.modSlot ? SLOTS[s.modSlot] : "", zeroLoadEquipped: !!s.zeroLoadEquipped,
    onOverview: !!s.onOverview,
    id: item.id, name: item.name, tableLabel: s.table || "Custom",
    profile: p ? { index: p.index + 1, count: p.count } : null,
    isSub: !!p && p.index > 0,
    qty: s.qty, load: s.load, cost: s.cost, note: s.note, ignoreLoad: !!s.ignoreLoad,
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
    id: item.id, name: item.name, container: s.container, perRound: s.perRound, current: s.current, max: s.max, unlimited: !!s.unlimited,
    loaded: s.loaded, load: money2(s.perRound * s.current), cost: s.cost, ignoreLoad: !!s.ignoreLoad,
    mods, tags, desc, standard: !mods.length && !tags.length, hasDetail: true
  };
}

/** The fitted attachments of a weapon, as rows for the sheet: bracket codes, a chip per attachment, any problems. */
export function attachmentRows(item, items = []) {
  const s = item.system;
  const list = s.attachments ?? [];
  const first = profileGroup(items.length ? items : [item], item)[0] ?? item;
  const base = { load: first.system.load, rarity: first.system.rarity ?? toNum(first.system.stats?.Rarity), tableKey: first.system.tableKey };
  const issues = list.length ? checkFitted(s.stats ?? {}, base, list) : {};
  const facts = weaponFacts(s.stats ?? {}, base);
  const rows = list.map(a => {
    const effect = String(Object.entries(a.stats ?? {}).find(([k]) => /^effect/i.test(k))?.[1] ?? "");
    const problems = (issues[a.uid] ?? []).map(i => ({ ...i, icon: i.level === "bad" ? "✗" : "⚠" }));
    return {
      uid: a.uid, name: a.name, code: codeOf(a.name) || baseName(a.name).slice(0, 2).toUpperCase(),
      ld: attachmentLoad(a), rarity: attachmentRarity(a, base.rarity), cost: attachmentCost(a, base.rarity),
      effect, changes: describeEffect(parseEffect(a, facts)),
      problems, bad: problems.some(i => i.level === "bad"), manual: problems.some(i => i.level === "manual")
    };
  });
  const codes = rows.map(r => r.code);
  return {
    rows, count: rows.length, label: codes.length ? `[${codes.join(", ")}]` : "",
    warn: rows.some(r => r.bad) ? "bad" : rows.some(r => r.manual) ? "manual" : ""
  };
}
