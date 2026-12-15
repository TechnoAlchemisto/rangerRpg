/**
 * The damage log on a character sheet: damage taken, damage dealt, and hand adjustments to health, shields, armor and wounds.
 * Entries live on the actor (flag ranger.damageLog), newest last. Pure helpers; the hook and the sheet use them.
 */
export const LOG_CAP = 1000;

/** [key, label, how to read it from health]; the order is the order a hit goes through. */
export const LOG_FIELDS = [
  ["shieldAblative", "Shield ablative", h => h.shieldAblative?.value],
  ["shieldHp", "Shield HP", h => h.shieldHp?.value],
  ["ablative", "Armor ablative", h => h.ablative?.value],
  ["armorHp", "Armor HP", h => h.armorHp?.value],
  ["hp", "HP", h => h.hp?.value],
  ["wounds", "Wounds", h => h.wounds]
];
// where the change shows up in an update, by key
const PATH = { shieldAblative: "system.health.shieldAblative.value", shieldHp: "system.health.shieldHp.value", ablative: "system.health.ablative.value", armorHp: "system.health.armorHp.value", hp: "system.health.hp.value", wounds: "system.health.wounds" };

const read = (changes, path) => {
  if (changes && Object.prototype.hasOwnProperty.call(changes, path)) return changes[path]; // a flat key
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), changes); // or a nested object
};

/** What an update changes among the logged numbers: [{ label, from, to }] (only real changes). */
export function healthChanges(health, changes) {
  const out = [];
  for (const [key, label, get] of LOG_FIELDS) {
    const to = read(changes, PATH[key]);
    if (to === undefined || to === null) continue;
    const from = get(health ?? {}) ?? 0;
    if (Number(to) !== Number(from)) out.push({ label, from: Number(from), to: Number(to) });
  }
  return out;
}

/**
 * A log entry for an update, or null if nothing logged changed. `tag` says why: { kind: "in", source } for damage taken,
 * { kind: "undo", source } for an undone hit, { kind: "manual" } for a hand edit on the sheet.
 */
export function entryFromUpdate(health, changes, tag, now = Date.now()) {
  const ch = healthChanges(health, changes);
  if (!ch.length) return null;
  return { t: now, kind: tag.kind ?? "manual", who: tag.source ?? "", c: ch.map(x => [x.label, x.from, x.to]) };
}

/** Damage this character dealt: totals = { shield, shieldAblative, ablative, armor, hp } as the damage engine reports them. */
export function outgoingEntry({ target, source, totals }, now = Date.now()) {
  const names = { shieldAblative: "Shield ablative", shield: "Shield", ablative: "Armor ablative", armor: "Armor", hp: "HP" };
  const c = Object.entries(names).filter(([k]) => Number(totals?.[k]) > 0).map(([k, l]) => [l, Number(totals[k])]);
  return { t: now, kind: "out", who: target ?? "", source: source ?? "", c };
}

/** Add an entry, dropping the oldest beyond the cap. */
export function pushEntry(log, entry, cap = LOG_CAP) {
  const next = [...(Array.isArray(log) ? log : []), entry];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

const sign = n => (n > 0 ? `+${n}` : `${n}`);
export const KIND_LABEL = { in: "Took", out: "Dealt", manual: "Edited", undo: "Undone" };

/** One entry as a row for the sheet: { kind, label, text, t }. */
export function entryView(e) {
  const c = e.c ?? [];
  let text;
  if (e.kind === "out") {
    const parts = c.map(([l, n]) => `${l} ${n}`).join(", ");
    text = `${e.source ? `${e.source} ` : ""}→ ${e.who || "target"}: ${parts || "no damage got through"}`;
  } else if (e.kind === "undo" && !c.length) text = e.who || "A hit was undone";
  else if (e.kind === "in" || e.kind === "undo") {
    const parts = c.map(([l, from, to]) => `${l} ${sign(to - from)} (${from} → ${to})`).join(", ");
    text = `${e.who ? `${e.who}: ` : ""}${parts}`;
  } else text = c.map(([l, from, to]) => `${l} ${from} → ${to} (${sign(to - from)})`).join(", ");
  return { kind: e.kind, label: KIND_LABEL[e.kind] ?? "", text, t: e.t };
}

/** The log as rows for the sheet, newest first, at most `limit` of them. */
export function logRows(log, limit = 100) {
  const list = Array.isArray(log) ? log : [];
  return { rows: list.slice(-limit).reverse().map(entryView), total: list.length, hidden: Math.max(0, list.length - limit) };
}

/** Put damage a character dealt (or the undoing of it) in their own log. Quietly skipped for anyone but a character we may edit. */
export async function logOutgoing(actorId, info) {
  const actor = actorId ? globalThis.game?.actors?.get?.(actorId) : null;
  if (!actor || actor.type !== "ranger") return;
  const entry = info.undo ? { t: Date.now(), kind: "undo", who: `Undid ${info.source ? `${info.source} → ` : ""}${info.target ?? "target"}`, c: [] } : outgoingEntry(info);
  try { await actor.setFlag("ranger", "damageLog", pushEntry(actor.getFlag("ranger", "damageLog"), entry)); } catch (err) { /* no permission to write that sheet */ }
}

/** Delete the damage log of one character, or (the string "all") of every character. */
export async function purgeDamageLogs(which) {
  const actors = which === "all" ? [...(globalThis.game?.actors?.contents ?? globalThis.game?.actors ?? [])].filter(a => a.type === "ranger") : [which];
  for (const a of actors) if ((a.getFlag("ranger", "damageLog") ?? []).length) await a.unsetFlag("ranger", "damageLog");
}
