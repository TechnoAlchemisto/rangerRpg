/**
 * Ammo rules, pure (no Foundry globals) so they can be tested in Node.
 *
 * An ammo stack's catalog stats are changes to the weapon it is fired from:
 *   Accuracy / Recoil / Range / Damage / Penetration: "+2", "-1", "-1d8", or "-" for no change.
 *   Tags: "(+) Rending, (-) Anti-Personnel, (+) Rupture 3". (+) adds a tag, (-) removes it.
 *         A signed number ("Rupture +3") adds to the weapon's value; an unsigned one sets it.
 */

const keyOf = s => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
/** The catalog spells a few classes two ways (".44" and ".44 Magnum", ".66mm" and ".66''"); fold them together. */
const CLASS_ALIAS = { ".44": ".44 Magnum", ".66''": ".66mm", ".66\"": ".66mm" };
const normClass = s => { const c = String(s ?? "").trim().replace(/^0\./, "."); return CLASS_ALIAS[c] ?? c; };
const firstLine = s => String(s ?? "").split("\n")[0].trim();
const isNone = s => !s || /^[-–—]+$/.test(s) || /^see weapon$/i.test(s);

export const STAT_KEYS = ["Accuracy", "Recoil", "Range", "Damage", "Penetration"];

/** "12 Gauge (Slug)" -> "12 Gauge"; "0.223 (Standard)" -> ".223" */
export const classOfName = name => normClass(firstLine(name).replace(/\s*\(.*$/, ""));

/** The ammo class a weapon fires, or null (melee, grenades, "-"). */
export function weaponAmmoClass(stats) {
  const s = firstLine(stats?.["Standard Ammo"]);
  if (isNone(s) || /^melee/i.test(s)) return null;
  return classOfName(s) || null;
}
/** "9x19mm (Standard)" the weapon's own ammo. */
export const standardAmmoName = stats => firstLine(stats?.["Standard Ammo"]);

/** Class of an ammo stack Item (or catalog entry): its Ammo Class stat, else the part of its name before "(". */
export const stackClass = item => normClass(item.system?.stats?.["Ammo Class"] ?? "") || classOfName(item.name);

/** Every ammo class the catalog has, so weapons with no real ammo (grenades, batteries) aren't tracked. */
export const ammoClassesIn = ammoTable => new Set((ammoTable?.items ?? []).map(i => classOfName(i.name)));

/** Same ammo even if the catalog words it differently ("Ball and Powder" / "Ball & Powder", "Fuel Tank" / "Fuel"). */
const ammoKey = name => {
  const s = firstLine(name), m = s.match(/\(([^)]*)\)/);
  const type = (m?.[1] ?? "").toLowerCase().replace(/\band\b/g, "").replace(/[^a-z0-9]/g, "").replace(/^fueltank$/, "fuel");
  return `${classOfName(s)}|${type}`;
};
export const sameAmmo = (a, b) => !!a && !!b && ammoKey(a) === ammoKey(b);

export const compatibleStacks = (items, cls) => [...items].filter(i => i.type === "ammo" && cls && stackClass(i) === cls);

/** Which stack a reload should use unless the player picks another: what's loaded now, then standard ammo, then any. */
export function pickDefaultStack(stacks, { loadedName, standardName } = {}) {
  const usable = stacks.filter(s => (s.system?.current ?? 0) > 0);
  return usable.find(s => sameAmmo(s.name, loadedName)) ?? usable.find(s => sameAmmo(s.name, standardName)) ?? usable[0] ?? null;
}

/** Small snapshot kept on the weapon so ammo effects still apply after the stack is used up or deleted. */
export function ammoSnapshot(stack) {
  const st = stack.system?.stats ?? {}, keep = {};
  for (const k of [...STAT_KEYS, "Ammo Class", "Ammo Type"]) if (st[k] !== undefined) keep[k] = st[k];
  const tagKey = Object.keys(st).find(k => /tags/i.test(k));
  if (tagKey) keep.Tags = st[tagKey];
  return { name: stack.name, stats: keep };
}

// ---------- numeric modifiers
/** "+2" | -1 | "-1d8" | "-1*" | "-" -> { flat, dice: [{ sign, text }] } or null for no change. */
export function parseMod(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v ? { flat: v, dice: [] } : null;
  const s = String(v).trim().replace(/\*/g, "").replace(/[−–]/g, "-").replace(/\s+/g, "");
  if (isNone(s)) return null;
  let flat = 0; const dice = [];
  for (const m of s.matchAll(/([+-]?)(\d+d\d+|\d+(?:\.\d+)?)/gi)) {
    const sign = m[1] === "-" ? -1 : 1;
    if (/d/i.test(m[2])) dice.push({ sign, text: m[2].toLowerCase() });
    else flat += sign * Number(m[2]);
  }
  return flat || dice.length ? { flat, dice } : null;
}

/** Add an ammo modifier to a damage formula: ("2d6+1", +2) -> "2d6+3", ("1d8", "-1d8") -> "1d8-1d8". Null stays null. */
export function addToFormula(base, mod) {
  if (!base || !mod) return base ?? null;
  const parts = [], dice = []; let flat = 0;
  if (/^[\dd+\-\s]+$/i.test(base)) {
    for (const m of base.matchAll(/([+-]?)\s*(\d+d\d+|\d+)/gi)) {
      const sign = m[1] === "-" ? -1 : 1;
      /d/i.test(m[2]) ? dice.push({ sign, text: m[2].toLowerCase() }) : (flat += sign * Number(m[2]));
    }
  } else return `${base}${mod.flat ? (mod.flat > 0 ? "+" : "") + mod.flat : ""}${mod.dice.map(d => (d.sign < 0 ? "-" : "+") + d.text).join("")}`;
  dice.push(...mod.dice); flat += mod.flat;
  dice.forEach((d, i) => parts.push((d.sign < 0 ? "-" : i ? "+" : "") + d.text));
  if (flat) parts.push((flat > 0 && parts.length ? "+" : "") + flat);
  return parts.join("") || "0";
}

// ---------- tags
/** "(+) Rending, (-) Anti-Personnel, (-) Rupture (All)" -> [{ sign, name, key, value, relative, all }] */
export function parseTagOps(str) {
  const ops = []; let sign = "+";
  for (let piece of String(str ?? "").split(/,|(?=\([+-]\))/).map(s => s.trim()).filter(Boolean)) {
    const m = piece.match(/^\(([+-])\)\s*(.*)$/);
    if (m) { sign = m[1]; piece = m[2]; }
    piece = piece.replace(/\*+$/, "").trim();
    if (isNone(piece)) continue;
    const all = /\(all\)/i.test(piece);
    piece = piece.replace(/\s*\(all\)/i, "").trim();
    const n = piece.match(/^(.*?)(?:\s+([+-]?)(\d+))?$/);
    const key = keyOf(n[1]);
    if (key) ops.push({ sign, name: n[1].trim(), key, value: n[3] !== undefined ? Number(n[3]) : null, relative: n[2] || null, all });
  }
  return ops;
}

/** Apply ammo tag changes to a weapon's Tags string and return the new string. */
export function applyAmmoTags(tagStr, ops) {
  const entries = String(tagStr ?? "").split(/[,\n]/).map(s => s.trim()).filter(s => s && !/^-+$/.test(s)).map(raw => {
    const m = raw.replace(/\*+$/, "").match(/^(.*?)(?:\s+(\d+))?$/);
    return { name: m[1].trim(), key: keyOf(m[1]), value: m[2] !== undefined ? Number(m[2]) : null };
  });
  for (const op of ops) {
    const at = entries.findIndex(e => e.key === op.key);
    if (op.sign === "-") { if (at >= 0) entries.splice(at, 1); continue; }
    if (at < 0) { entries.push({ name: op.name, key: op.key, value: op.value }); continue; }
    const cur = entries[at];
    if (op.value === null) continue;
    if (op.relative && cur.value !== null) cur.value += op.relative === "-" ? -op.value : op.value;
    else cur.value = Math.max(cur.value ?? 0, op.value);
  }
  return entries.map(e => (e.value !== null ? `${e.name} ${e.value}` : e.name)).join(", ");
}

const sgn = n => (n > 0 ? `+${n}` : `${n}`);

/** Everything a loaded ammo type changes, as numbers plus short labels for the sheet and chat card. */
export function ammoEffects(ammoStats) {
  const st = ammoStats ?? {};
  const num = k => parseMod(st[k]);
  const acc = num("Accuracy")?.flat ?? 0, recoil = num("Recoil")?.flat ?? 0, range = num("Range")?.flat ?? 0, pen = num("Penetration")?.flat ?? 0;
  const dmg = num("Damage");
  const tagKey = Object.keys(st).find(k => /tags/i.test(k));
  const tagOps = parseTagOps(tagKey ? st[tagKey] : "");
  const labels = [];
  if (acc) labels.push(`Accuracy ${sgn(acc)}`);
  if (recoil) labels.push(`Recoil ${sgn(recoil)}`);
  if (range) labels.push(`Range ${sgn(range)}`);
  const dmgText = dmg ? [dmg.flat ? sgn(dmg.flat) : "", ...dmg.dice.map(d => (d.sign < 0 ? "-" : "+") + d.text)].join("") : "";
  if (dmg) labels.push(`Damage ${dmgText}`);
  if (pen) labels.push(`Penetration ${sgn(pen)}`);
  for (const o of tagOps) labels.push(`${o.sign === "-" ? "Removes" : "Adds"} ${o.name}${o.all ? " (all)" : o.value !== null ? ` ${o.relative ?? ""}${o.value}` : ""}`);
  return { acc, recoil, range, pen, dmg, dmgText, tagOps, labels, any: labels.length > 0 };
}
