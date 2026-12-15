/**
 * Certification rules that need no Foundry globals (so they can be tested in Node and shared with the web app):
 * reading a "Requires:" line, checking it against a character, the text of the chat card, and which certifications
 * might matter for an attack.
 *
 * NOT AUTOMATED YET: most certifications are only shown and tracked (text, action cost, "used" box). Only the
 * requirement check and the attack-roll reminders below act on them. Expand this module when a certification's
 * effect should change a roll (see docs/EDITING.md, "Certifications").
 */
import { RANGER } from "./config.mjs";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plain = s => String(s ?? "").toLowerCase().replace(/[’‘]/g, "'").replace(/[\[\]]/g, "").replace(/\s+/g, " ").trim();

const ATTRS = { agility: "agi", agi: "agi", body: "body", ego: "ego", wits: "wits" };
const WEAPON_WORDS = { pistol: "pistols", pistols: "pistols", melee: "melee", longarm: "longarm", longarms: "longarm", shotgun: "shotgun", shotguns: "shotgun", carbine: "carbine", carbines: "carbine", exotic: "exotic", ordnance: "ordnance", heavy: "heavy" };
const SKILL_ALIASES = { communications: "knowledgeCommunications" };

/** The skill key a label such as "Stealth" or "Knowledge (Unnatural)" stands for, or "" if unknown. */
function skillKey(label) {
  const l = plain(label);
  for (const [k, s] of Object.entries(RANGER.skills)) if (plain(s.label) === l) return k;
  return SKILL_ALIASES[l] ?? "";
}

/** The weapon skill a label such as "Weapons (Pistols)", "Melee Weapons" or "Longarms" stands for: a key, "any", or "". */
function weaponKey(label) {
  const l = plain(label);
  let m = l.match(/^weapons? \(([^)]+)\)$/);
  const word = m ? m[1].trim() : l.replace(/ weapons?$/, "").replace(/^weapons? /, "");
  if (word === "any" || word === "skill" || l === "weapon skill") return "any";
  return WEAPON_WORDS[word] ?? "";
}

/**
 * Reads a requirement line such as "Tactics 4, Ego 2", "Weapons (Pistols) 1, or Weapons (Melee) 1" or
 * "Cowboy II, Weapons (Carbines) 7". Parts it does not understand ("Auto 2+ weapon") are kept as kind "note"
 * and never block anyone. Returns { mode: "all" | "any", reqs }.
 */
export function parseRequirements(text) {
  if (/\?/.test(String(text ?? ""))) return { mode: "all", reqs: [{ kind: "note", text: String(text).trim() }] }; // unfinished ("Ordnance and Armorer?")
  const parts = String(text ?? "").replace(/\band\b/gi, ",").split(",").map(p => p.trim()).filter(Boolean);
  let mode = "all";
  const reqs = parts.map(raw => {
    let t = raw.replace(/^\(?\s*requires:?\s*/i, "").replace(/[\[\]]/g, "");
    while (t.endsWith(")") && t.split(")").length > t.split("(").length) t = t.slice(0, -1);
    if (/^or\s+/i.test(t)) { mode = "any"; t = t.replace(/^or\s+/i, ""); }
    t = t.replace(/[?.]+$/, "").replace(/^\[|\]$/g, "").trim();
    const lv = t.match(/^level\s+(\d+)/i);
    if (lv) return { kind: "level", value: Number(lv[1]), text: `Level ${lv[1]}` };
    const num = t.match(/^(.*?)[\s:]*(?:of\s+)?(\d+)\s*(?:\+|or higher|or more)?$/i);
    if (num) {
      const label = num[1].trim(), value = Number(num[2]);
      if (ATTRS[label.toLowerCase()]) return { kind: "attr", key: ATTRS[label.toLowerCase()], value, text: `${label} ${value}` };
      const wk = weaponKey(label);
      if (wk) return { kind: "weapon", key: wk, value, text: `${wk === "any" ? "Any weapon skill" : (RANGER.weaponSkills[wk]?.label ?? label)} ${value}` };
      const sk = skillKey(label);
      if (sk) return { kind: "skill", key: sk, value, text: `${RANGER.skills[sk].label} ${value}` };
      return { kind: "note", text: raw };
    }
    const bare = weaponKey(t); // "Weapons (Melee)" with no level: just some skill in it
    if (bare && bare !== "any") return { kind: "weapon", key: bare, value: 1, text: `${RANGER.weaponSkills[bare].label} 1` };
    // No number: another certification, as long as it looks like a name
    if (/^[A-Z][\w'’:\-\s]{2,}$/.test(t) && !/\bweapon\b/i.test(t)) return { kind: "cert", name: t, text: t };
    return { kind: "note", text: raw };
  });
  return { mode, reqs };
}

/** "Infantry Training I" and "Infantry Training" are the same certification. */
const certBase = n => plain(n).replace(/ i$/, "");
export const sameCert = (a, b) => plain(a) === plain(b) || certBase(a) === certBase(b);

/**
 * Does the character meet this requirement line? `who` = { attrs, skills, weaponSkills, level, certNames }.
 * Returns { ok, unmet: [text of what is missing] }. Parts that are only notes are ignored.
 */
export function meetsRequirements(text, who) {
  const { mode, reqs } = parseRequirements(text);
  const checks = reqs.filter(r => r.kind !== "note").map(r => {
    let ok = true;
    if (r.kind === "attr") ok = (who.attrs?.[r.key] ?? 0) >= r.value;
    else if (r.kind === "skill") ok = (who.skills?.[r.key] ?? 0) >= r.value;
    else if (r.kind === "weapon") ok = r.key === "any" ? Math.max(0, ...Object.values(who.weaponSkills ?? {})) >= r.value : (who.weaponSkills?.[r.key] ?? 0) >= r.value;
    else if (r.kind === "level") ok = (who.level ?? 1) >= r.value;
    else if (r.kind === "cert") ok = [...(who.certNames ?? [])].some(n => sameCert(n, r.name));
    return { ok, text: r.text };
  });
  if (!checks.length) return { ok: true, unmet: [] };
  const ok = mode === "any" ? checks.some(c => c.ok) : checks.every(c => c.ok);
  return { ok, unmet: ok ? [] : checks.filter(c => !c.ok).map(c => c.text) };
}

/** The "Once per Day" style line: shows the action cost and the limit together. */
export const costLine = c => [c.action, c.limit].map(s => String(s ?? "").trim()).filter(Boolean).join(" - ");

/** HTML for the chat card that "Show" posts. */
export function certCardHtml(cert, { actorName = "" } = {}) {
  const head = [cert.section === "civil" ? "Civil" : cert.tier ? `Tier ${cert.tier}` : "", cert.cost ? `Cost ${cert.cost}` : ""].filter(Boolean).join(" · ");
  const line = costLine(cert);
  const paras = String(cert.description ?? cert.text ?? "").split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div class="ranger-card cert-card">
    <h3>${esc(cert.name)}</h3>
    ${head ? `<p class="hint">${esc(head)}${actorName ? ` · ${esc(actorName)}` : ""}</p>` : ""}
    ${line ? `<p><strong>${esc(line)}</strong></p>` : ""}
    ${cert.requires ? `<p class="hint">Requires: ${esc(cert.requires)}</p>` : ""}
    ${paras}
  </div>`;
}

// ---- Attack roll reminders ---------------------------------------------------------------------------------

const TYPE_WORDS = [
  ["shotgun", /\bshotguns?\b/i], ["longarm", /\blongarms?\b|\bsniper\b|\bsharpshooter\b/i], ["melee", /\bmelee\b|\bbayonet\b|\bcleave\b|\bparry\b|\bcharge\b/i],
  ["exotic", /\bexotic\b/i], ["ordnance", /\bordnance\b|\bgrenad/i], ["heavy", /\bheavy weapons?\b/i], ["carbine", /\bcarbines?\b/i], ["pistols", /\bpistols?\b|\bsidearms?\b/i]
];
const ATTACK_WORDS = /\b(attacks?|aim(?:ing)?|crit|hit|damage|fire|shoot|recoil|accuracy|penetration|auto value|full action)\b/i;

/**
 * Certifications the character owns that might help with this weapon, so the attack window can remind them.
 * A rough match on the certification's text (weapon types it names, and attack words): a reminder, never a rule.
 * `info` is weaponInfo(): { melee, thrown, typeSkills, sidearm }.
 */
/** Certifications whose effect the sheet applies itself, so they are not listed as reminders. */
const APPLIED = new Set(["melee expert", "exotic deadliness"]);

export function certsForAttack(certs, info) {
  const types = new Set(info.typeSkills ?? []);
  if (info.melee) types.add("melee");
  if (info.thrown) types.add("ordnance");
  return certs.filter(c => {
    if (c.section === "civil" || APPLIED.has(plain(c.name))) return false;
    const hay = `${c.name}\n${c.description ?? c.text ?? ""}`;
    if (!ATTACK_WORDS.test(hay)) return false;
    const named = TYPE_WORDS.filter(([, re]) => re.test(hay)).map(([k]) => k);
    if (!named.length) return !/^command:/i.test(c.name);
    return named.some(k => types.has(k) || (k === "pistols" && info.sidearm));
  });
}

/** Library entries become item data. */
export const certItemData = entry => ({
  name: entry.name, type: "certification",
  system: {
    description: entry.text ?? "", cost: entry.cost ?? 1, tier: entry.tier ?? 0, section: entry.section ?? "combat",
    action: entry.action ?? "", limit: entry.limit ?? "", requires: entry.requires ?? "", ref: `cert:${plain(entry.name).replace(/[^a-z0-9]+/g, "-")}`
  }
});

// ---- Library ------------------------------------------------------------------------------------------------

/** What a requirement check needs to know about a character. */
export const certWho = actor => ({
  attrs: actor.system.attrs, skills: actor.system.skills, weaponSkills: actor.system.derived?.weaponSkills ?? {},
  level: actor.system.level, certNames: actor.items.filter(i => i.type === "certification").map(i => i.name)
});

/** A requirement for display: one line per comma-separated part (not splitting inside parentheses), "of 2 or Higher" as "2+". */
export function requirementLines(text) {
  const parts = []; let depth = 0, cur = "";
  for (const ch of String(text ?? "")) {
    if (ch === "(") depth++; else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && !depth) { parts.push(cur); cur = ""; } else cur += ch;
  }
  parts.push(cur);
  return parts.map(t => t.trim().replace(/\s+/g, " ")
    .replace(/\s+(?:of\s+)?(\d+)\s+or\s+(?:higher|more|greater|above)\b/i, " $1+")
    .replace(/:\s*(\d)/, " $1")).filter(Boolean);
}

/** Library entries with whether this character qualifies, what is missing, and whether they already have it. */
export function libraryRows(entries, who) {
  const have = new Set(who.certNames.map(plain));
  return entries.map(e => {
    const r = meetsRequirements(e.requires, who);
    return { ...e, qualifies: r.ok, unmet: r.unmet.flatMap(requirementLines), reqLines: requirementLines(e.requires), owned: have.has(plain(e.name)), costLine: costLine(e) };
  });
}
