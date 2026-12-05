/**
 * Weapon attachments. Pure functions, no Foundry globals, so they can be tested in Node.
 *
 * An attachment on a weapon is stored as { uid, ref, name, section, stats }, where `stats` is a
 * snapshot of the catalog row (LD, Rarity, Cost, Restriction..., Effect). The weapon's own stats are never
 * rewritten: `applyAttachments` returns a modified copy that the attack rules read.
 */

export const STAT_NAMES = ["Accuracy", "Recoil", "Range", "Damage", "Penetration"];

const DASHES = /^-+$/;
const lc = v => String(v ?? "").trim().toLowerCase();
export const toNum = v => {
  if (typeof v === "number") return v;
  const t = String(v ?? "").trim().replace(/[$,\s]/g, "");
  return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
const field = (stats, re) => { const k = Object.keys(stats ?? {}).find(x => re.test(x)); return k ? String(stats[k] ?? "") : ""; };
const keyOf = (stats, re) => Object.keys(stats ?? {}).find(x => re.test(x));
const sentences = text => String(text).split("\n").flatMap(t => t.split(/(?<=\.)\s+(?=[A-Z+(])/)).map(t => t.trim()).filter(Boolean);
const signed = n => (n > 0 ? `+${n}` : String(n));

/** "Hunter [BY, SA]" style codes come from a trailing "(XX)" in the name; "Flashlight(FL)" has no space. */
export const codeOf = name => (String(name).match(/\(([A-Za-z0-9]{1,3})\)\s*$/)?.[1] ?? "").toUpperCase();
export const baseName = name => String(name).replace(/\s*\([A-Za-z0-9]{1,3}\)\s*$/, "").trim();
export const bracketCodes = attachments => (attachments ?? []).map(a => codeOf(a.name) || baseName(a.name).slice(0, 2).toUpperCase()).filter(Boolean);

/** What a weapon "is", for the restriction checks. */
export function weaponFacts(stats, { load = 0, rarity = null, tableKey = "" } = {}) {
  const type = lc(stats?.Type);
  const parts = type.replace(/\([^)]*\)/g, "").split(/\n|\/|,|\s+or\s+/).map(s => s.trim()).filter(Boolean);
  const tags = lc(field(stats, /tags/i));
  const ammo = String(stats?.["Standard Ammo"] ?? "").split("\n")[0];
  const klass = (() => { const m = ammo.trim().match(/^(.*?)\s*\(([^)]*)\)$/); return lc(m ? m[1] : ammo); })();
  return {
    type: parts.join(" "),
    melee: parts.includes("melee"),
    sidearm: /\bsidearm\b/.test(tags),
    thrown: type.includes("thrown") || /\bthrown\b/.test(tags),
    ordnance: parts.includes("ordnance"),
    shotgun: parts.some(p => p.includes("shotgun")),
    longarm: parts.some(p => p.includes("longarm")),
    heavy: parts.some(p => p.includes("heavy")),
    superheavy: /superheavy/.test(tags),
    dart: /dart/.test(lc(ammo)) || /dart/.test(lc(stats?.Name)),
    partialReload: /partial reload/.test(tags),
    unique: tableKey === "unique",
    usesAmmo: !!ammo.trim() && ammo.trim() !== "-" && !/^melee/i.test(ammo.trim()),
    capType: (String(stats?.Capacity ?? "").split("\n")[0].trim().match(/([a-z])$/i)?.[1] ?? "").toLowerCase(),
    ld: load || 0,
    rarity: rarity ?? toNum(stats?.Rarity),
    ammoClass: klass,
    auto: toNum(stats?.Auto) ?? 0
  };
}

/* ---------- reading an attachment's Effect text ---------- */

const STAT_RE = /([+-])\s?(\d+)\s*(accuracy|recoil|range|penetration|damage)\b(?!\s+(?:on|when|if|against|while|per))/gi;
const BY_RE = /(increas(?:e|es|ing)|rais(?:e|es|ing)|reduc(?:e|es|ing)|decreas(?:e|es|ing)|lower(?:s|ing)?)\s+(?:its\s+|the\s+)?(accuracy|recoil|range|penetration|damage)\s+by\s+\+?(\d+)/gi;
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);

/** The numbers and tag changes an attachment's Effect text gives, plus anything left for the player to apply by hand. */
export function parseEffect(att, facts = {}) {
  const out = { stats: {}, unwieldy: 0, crit: 0, partial: 0, cap: 0, capType: "", add: [], remove: [] };
  const bump = (name, n) => { const k = cap1(name.toLowerCase()); out.stats[k] = (out.stats[k] ?? 0) + n; };
  for (let line of sentences(field(att.stats, /^effect/i))) {
    if (/^non-superheavy/i.test(line) && facts.superheavy) continue;
    let m;
    line = line.replace(/\+\s*\(?\s*auto\s*\*\s*(\d+)\s*\)?\s*capacity/gi, (_, k) => { out.cap += Number(k); return ""; });
    line = line.replace(/\+\s*auto\s+capacity/gi, () => { out.cap += 1; return ""; });
    if ((m = line.match(/becomes type ([a-z]) capacity/i))) out.capType = m[1].toLowerCase();
    if ((m = line.match(/increase the partial reload value of the weapon by \+?(\d+)/i))) out.partial += Number(m[1]);
    if ((m = line.match(/reduc(?:e|es)\s+the\s+unwieldy\s+tag\s+of\s+a\s+weapon\s+by\s+(\d+)/i))) out.unwieldy -= Number(m[1]);
    if ((m = line.match(/unwieldy\s*([+-])\s?(\d+)/i))) out.unwieldy += (m[1] === "-" ? -1 : 1) * Number(m[2]);
    for (const c of line.matchAll(/([+-])\s?(\d+)\s*crit(?:ical)?\s*range/gi)) out.crit += (c[1] === "-" ? -1 : 1) * Number(c[2]);
    for (const c of line.matchAll(STAT_RE)) bump(c[3], (c[1] === "-" ? -1 : 1) * Number(c[2]));
    for (const c of line.matchAll(BY_RE)) bump(c[2], (/^(reduc|decreas|lower)/i.test(c[1]) ? -1 : 1) * Number(c[3]));
    for (const c of line.matchAll(/adds?\s+the\s+([A-Za-z' -]+?)\s+tag\b/gi)) out.add.push(c[1].replace(/'/g, "").trim());
    for (const c of line.matchAll(/(?:^|[,\s(])\+\s?([A-Z][A-Za-z-]*)\b/g)) out.add.push(c[1]);
    if ((m = line.match(/removes?\s+(?:the\s+)?(.+?)\s+tags?\b/i))) {
      for (const part of m[1].split(/,|\s+and\s+/)) { const t = part.replace(/['"]/g, "").trim(); if (t) out.remove.push(t); }
    }
  }
  return out;
}

/** Short labels for what an effect changes, for chips and tooltips. */
export function describeEffect(fx) {
  const t = Object.entries(fx.stats).filter(([, n]) => n).map(([k, n]) => `${k} ${signed(n)}`);
  if (fx.unwieldy) t.push(`Unwieldy ${signed(fx.unwieldy)}`);
  if (fx.crit) t.push(`Crit range ${signed(fx.crit)}`);
  if (fx.partial) t.push(`Partial reload ${signed(fx.partial)}`);
  if (fx.cap) t.push(`Capacity +Auto × ${fx.cap}`);
  if (fx.capType) t.push(`Capacity becomes type ${fx.capType}`);
  for (const a of fx.add) t.push(`+${a} tag`);
  for (const r of fx.remove) t.push(`−${r} tag`);
  return t;
}

/* ---------- applying attachments to a weapon's stats ---------- */

/** Adds a number to a stat string: "3" -> "5", "1d6 + 8" -> "1d6 + 10", "-" -> "2". Unusual text is left alone. */
export function addToStat(name, value, n) {
  const v = String(value ?? "").trim();
  if (!n) return { value: v, applied: false };
  if (v === "" || DASHES.test(v)) return { value: String(n), applied: true };
  if (/^[+-]?\d+(\.\d+)?$/.test(v)) return { value: String(Number(v) + n), applied: true };
  if (name === "Damage") {
    const m = v.match(/^(\d+d\d+)(?:\s*([+-])\s*(\d+))?$/i);
    if (m) {
      const flat = (m[2] === "-" ? -1 : 1) * Number(m[3] ?? 0) + n;
      return { value: flat === 0 ? m[1] : `${m[1]} ${flat < 0 ? "-" : "+"} ${Math.abs(flat)}`, applied: true };
    }
  }
  return { value: v, applied: false };
}

const tagBase = t => t.toLowerCase().replace(/[\s\d.+-]+$/, "").trim();

/**
 * Applies a list of attachments to a weapon's catalog stats.
 * Returns { stats, capDelta, changes, notes, tags }: a modified copy of the stats (the original is untouched),
 * the extra capacity to add to a weapon-level override, which stats changed and by how much, and any notes.
 */
export function applyAttachments(stats, attachments, facts = {}) {
  const out = { ...stats };
  const total = { stats: {}, unwieldy: 0, crit: 0, partial: 0, cap: 0, capType: "", add: [], remove: [] };
  for (const att of attachments ?? []) {
    const fx = parseEffect(att, facts);
    for (const [k, n] of Object.entries(fx.stats)) total.stats[k] = (total.stats[k] ?? 0) + n;
    total.unwieldy += fx.unwieldy; total.crit += fx.crit; total.partial += fx.partial; total.cap += fx.cap;
    if (fx.capType) total.capType = fx.capType;
    total.add.push(...fx.add); total.remove.push(...fx.remove);
  }
  const changes = {}, notes = [];
  for (const name of STAT_NAMES) {
    const n = total.stats[name];
    if (!n) continue;
    const key = keyOf(stats, new RegExp(`^${name}$`, "i")) ?? name;
    const r = addToStat(name, stats?.[key], n);
    if (r.applied) { out[key] = r.value; changes[name] = signed(n); }
    else notes.push(`${name} ${signed(n)} wasn't applied (this weapon's ${name} isn't a plain number). Apply it by hand.`);
  }

  // Capacity: "+Auto × k" and type changes, on every line of the capacity cell
  const capKey = keyOf(stats, /^capacity$/i);
  let capDelta = 0;
  if (capKey && (total.cap || total.capType)) {
    const auto = facts.auto || 1;
    capDelta = total.cap * auto;
    out[capKey] = String(stats[capKey] ?? "").split("\n").map(l => {
      const m = l.trim().match(/^(\d+)\s*([a-z])$/i);
      return m ? `${Number(m[1]) + capDelta} ${total.capType || m[2]}` : l;
    }).join("\n");
    changes.Capacity = [capDelta ? `+${capDelta}` : "", total.capType ? `type ${total.capType}` : ""].filter(Boolean).join(", ");
  }

  // Tags
  const tagKey = keyOf(stats, /tags/i);
  let tags = String(tagKey ? stats[tagKey] ?? "" : "").split(/[,\n]/).map(t => t.trim()).filter(t => t && !DASHES.test(t));
  const added = [], removed = [], changed = [];
  const retag = (re, label, f, dropAtZero = false) => {
    tags = tags.flatMap(t => {
      const m = t.match(re);
      if (!m) return [t];
      const v = f(Number(m[1]));
      if (dropAtZero && v <= 0) { removed.push(t); return []; }
      const s = `${label} ${v}`; changed.push(s); return [s];
    });
  };
  if (total.unwieldy) {
    if (tags.some(t => /^unwieldy\s+\d+$/i.test(t))) retag(/^unwieldy\s+(\d+)$/i, "Unwieldy", v => Math.max(0, v + total.unwieldy), true);
    else if (total.unwieldy > 0) { tags.push(`Unwieldy ${total.unwieldy}`); added.push(`Unwieldy ${total.unwieldy}`); }
  }
  if (total.crit) {
    if (tags.some(t => /^crit\s+\d+$/i.test(t))) retag(/^crit\s+(\d+)$/i, "Crit", v => Math.max(2, v - total.crit));
    else notes.push(`Crit range ${signed(total.crit)} wasn't applied because this weapon has no Crit tag.`);
  }
  if (total.partial) retag(/^partial reload\s+(\d+)$/i, "Partial Reload", v => v + total.partial);
  for (const r of total.remove) {
    for (let i = tags.length - 1; i >= 0; i--) if (tagBase(tags[i]) === tagBase(r)) { removed.push(tags[i]); tags.splice(i, 1); }
  }
  for (const a of total.add) if (!tags.some(t => t.toLowerCase() === a.toLowerCase())) { tags.push(a); added.push(a); }
  if (tagKey && (added.length || removed.length || changed.length)) out[tagKey] = tags.join(", ");

  return { stats: out, capDelta, changes, notes, tags: { added, removed, changed } };
}

/* ---------- rarity, cost, load ---------- */

/** "Weapon + 2" is relative to the weapon's rarity; "Weapon + 2 OR 8" is read as the first part. Null when unknown. */
export function attachmentRarity(att, weaponRarity) {
  const r = String(att.stats?.Rarity ?? "").trim();
  const m = r.match(/^weapon(?:\s*\+\s*(\d+))?/i);
  return m ? (weaponRarity == null ? null : weaponRarity + Number(m[1] ?? 0)) : toNum(r);
}

/** "Rarity * $150" multiplies the WEAPON's rarity; a plain number is a flat price. */
export function attachmentCost(att, weaponRarity) {
  const c = att.stats?.Cost;
  if (typeof c === "number") return c;
  const m = String(c ?? "").trim().match(/^rarity\s*\*\s*\$?\s*([\d,.]+)/i);
  return m ? (weaponRarity == null ? null : weaponRarity * Number(m[1].replace(/,/g, ""))) : toNum(c);
}

export const attachmentLoad = att => toNum(att.stats?.LD) ?? 0;

/** Load and list cost of an item's attachments. */
export function attachmentTotals(system) {
  const list = system?.attachments ?? [];
  // A weapon with several fire modes keeps its attachments on every profile; count them once, on the first.
  if (!list.length || system?.profile?.index > 0) return { load: 0, cost: 0 };
  const rarity = system.rarity ?? toNum(system.stats?.Rarity);
  return {
    load: list.reduce((n, a) => n + attachmentLoad(a), 0),
    cost: list.reduce((n, a) => n + (attachmentCost(a, rarity) ?? 0), 0)
  };
}

/* ---------- restrictions ---------- */

const WEAPON_KINDS = [
  { re: /ordnance/i, label: "ordnance", test: f => f.ordnance },
  { re: /sidearm/i, label: "sidearms", test: f => f.sidearm },
  { re: /shotgun/i, label: "shotguns", test: f => f.shotgun },
  { re: /longarm/i, label: "longarms", test: f => f.longarm },
  { re: /melee/i, label: "melee weapons", test: f => f.melee },
  { re: /superheavy/i, label: "superheavy weapons", test: f => f.superheavy },
  { re: /heavy/i, label: "heavy weapons", test: f => f.heavy },
  { re: /dart/i, label: "dart weapons", test: f => f.dart },
  { re: /pistol/i, label: "pistols", test: f => f.type.includes("pistol") },
  { re: /carbine/i, label: "carbines", test: f => f.type.includes("carbine") },
  { re: /thrown/i, label: "thrown weapons", test: f => f.thrown }
];

/** Attachments that can't share a weapon: a word in the restriction names the whole family. */
const FAMILIES = [
  { re: /underbarrel/i, test: n => /^underbarrel/i.test(n) },
  { re: /optic|sight|scope/i, test: n => /sight|scope|optic/i.test(n) },
  { re: /barrel/i, test: n => /barrel/i.test(n) && !/underbarrel/i.test(n) },
  { re: /su?pp?ress?or|silencer/i, test: n => /su?pp?ress?or|silencer/i.test(n) }
];

const AMMO_CLASS = /^\.?\d[\d.]*(?:x\d[\d.]*)?\s*[a-z]{0,3}$/i;
const cleanClause = s => s.toLowerCase().replace(/['"]/g, "").replace(/\bany other\b|\bother\b|\bany\b/g, "")
  .replace(/\b(weapons?|weaponry|attachments?)\b/g, "").replace(/^(a|an|the)\s+/, "").replace(/\s+/g, " ").trim();
const splitList = s => s.split(/,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+|\//i).map(t => t.trim()).filter(Boolean);

function matcher(clause, rangedSidearmsOnly) {
  const n = cleanClause(clause);
  if (!n) return null;
  if (AMMO_CLASS.test(n)) { const key = n.replace(/\s/g, ""); return { label: n, test: f => f.ammoClass.replace(/\s/g, "").includes(key) }; }
  const kind = WEAPON_KINDS.find(k => k.re.test(n));
  if (!kind) return null;
  return kind.label === "sidearms" && rangedSidearmsOnly
    ? { label: "ranged sidearms", test: f => f.sidearm && !f.melee && !f.thrown }
    : { label: kind.label, test: kind.test };
}

/**
 * What stops this attachment from being fitted? Returns [{ level: "bad" | "manual", text }]:
 * "bad" is a rule that is clearly broken; "manual" is a restriction the sheet can't judge, so check it by hand.
 * `facts` describe the weapon with the OTHER attachments already fitted; `others` are those other attachments.
 */
export function checkAttachment(att, facts, others = []) {
  const issues = [];
  const add = (level, text) => { if (!issues.some(i => i.text === text)) issues.push({ level, text }); };
  const only = []; // positive "only for X" matchers
  for (const raw of sentences(field(att.stats, /^restriction/i))) {
    const line = raw.replace(/\.$/, "").trim();
    let m;
    if (!line || /^if you/i.test(line)) continue;
    if (/must be magazine fed|capacity type m\b/i.test(line)) { if (facts.capType !== "m") add("bad", "Needs a magazine-fed weapon (capacity type m)."); }
    else if (/must have internal magazine|capacity type i\b/i.test(line)) { if (facts.capType !== "i") add("bad", "Needs a weapon with an internal magazine (capacity type i)."); }
    else if ((m = line.match(/weapon'?s ld must be (\d+) or higher/i))) { if (facts.ld < Number(m[1])) add("bad", `The weapon's load must be ${m[1]} or higher (this one is ${facts.ld}).`); }
    else if ((m = line.match(/requires weapon of rarity of (\d+) or higher/i))) {
      if (facts.rarity == null) add("manual", line);
      else if (facts.rarity < Number(m[1])) add("bad", `Needs a weapon of rarity ${m[1]} or higher (this one is ${facts.rarity}).`);
    }
    else if (/must be used on partial-?reload weapons/i.test(line)) { if (!facts.partialReload) add("bad", "Needs a partial-reload weapon."); }
    else if (/common sense/i.test(line)) { if (facts.ordnance || facts.heavy || facts.superheavy) add("manual", line + "."); }
    else if (/does not benefit/i.test(line)) { if (facts.heavy || facts.superheavy) add("manual", line + "."); }
    else if (/transferred between|cannot be modified|can only be used with/i.test(line)) add("manual", line + ".");
    else if ((m = line.match(/(?:cannot be (?:used|combined) (?:on|with)|incompatible with|not compatible with)\s+(.+)$/i))) {
      for (const part of splitList(m[1].replace(/\([^)]*\)/g, ""))) {
        const c = cleanClause(part);
        if (!c) continue;
        if (/^shotguns? using/.test(c)) { if (facts.shotgun) add("manual", "Can't be used with Shot-type ammo on a shotgun."); continue; }
        const fam = FAMILIES.find(f => f.re.test(c));
        if (fam) { for (const o of others.filter(x => fam.test(baseName(x.name)))) add("bad", `Conflicts with ${o.name}.`); continue; }
        const byName = c.length >= 4 ? others.filter(o => { const n = baseName(o.name).toLowerCase(); return n.includes(c) || c.includes(n); }) : [];
        if (byName.length) { for (const o of byName) add("bad", `Conflicts with ${o.name}.`); continue; }
        const kind = WEAPON_KINDS.find(k => k.re.test(c));
        if (kind && kind.test(facts)) add("bad", `Can't be used on ${kind.label}.`);
      }
    }
    else if ((m = line.match(/following ammo\s*\(([^)]+)\)/i))) { for (const part of m[1].split(",")) { const mt = matcher(part, false); if (mt) only.push(mt); } }
    else {
      const excluding = /excluding/i.test(line);
      const ms = splitList(line.replace(/\([^)]*\)/g, "")).map(p => matcher(p, excluding));
      if (ms.length && ms.every(Boolean)) only.push(...ms);
      else add("manual", line + ".");
    }
  }
  if (only.length && !only.some(o => o.test(facts))) add("bad", `Only for: ${[...new Set(only.map(o => o.label))].join(", ")}.`);
  if (/\barmou?r\b/i.test(att.name)) add("bad", "Made for armor, not weapons.");
  if (/\bammo\b/i.test(att.name) && !facts.usesAmmo) add("bad", "Needs a weapon that uses ammunition.");
  if (/^x$/i.test(String(att.stats?.Rarity ?? "").trim())) add("manual", "Rarity X: not for sale, so it needs your GM's approval.");
  if (facts.unique) add("bad", "Unique weapons can't take attachments.");
  if (att.section === "" && facts.melee) add("bad", "Can't be used on melee weapons. Use the Melee Mods instead.");
  else if (att.section === "" && facts.thrown) add("bad", "Can't be used on thrown weapons.");
  return issues.sort((a, b) => (a.level === b.level ? 0 : a.level === "bad" ? -1 : 1));
}

/** The weapon as the restriction checks should see it: base stats with the given attachments fitted. */
export function factsWith(stats, base, attachments) {
  const f0 = weaponFacts(stats, base);
  if (!attachments.length) return f0;
  const mod = applyAttachments(stats, attachments, f0);
  const load = (base.load || 0) + attachments.reduce((n, a) => n + attachmentLoad(a), 0);
  return weaponFacts(mod.stats, { load, rarity: base.rarity, tableKey: base.tableKey });
}

/** Issues for each fitted attachment, judged against the weapon with all the others fitted. */
export function checkFitted(stats, base, attachments) {
  return Object.fromEntries(attachments.map(a => {
    const others = attachments.filter(o => o.uid !== a.uid);
    return [a.uid, checkAttachment(a, factsWith(stats, base, others), others)];
  }));
}

/** For the picker: every catalog attachment with whether it fits this weapon right now. */
export function fitList(catalogItems, stats, base, attachments) {
  const facts = factsWith(stats, base, attachments);
  return catalogItems.map(item => {
    const cand = { uid: "__candidate", ref: item.id, name: item.name, section: item.section ?? "", stats: item.fields };
    const already = attachments.some(a => a.ref === item.id);
    const issues = already ? [] : checkAttachment(cand, facts, attachments);
    return { id: item.id, item, already, issues, ok: !already && !issues.some(i => i.level === "bad") };
  });
}

/** A gear item that is really an attachment (taken off a weapon, or bought and not fitted yet). */
export const isLooseAttachment = item => item?.type === "gear" && (item.system?.tableKey === "attachments" || String(item.system?.ref ?? "").startsWith("attachments:"));
