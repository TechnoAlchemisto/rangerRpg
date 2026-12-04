import { esc } from "./util.mjs";

/** A readable account of how one damage number came about. Pure. */

const nominalDice = formula => [...String(formula ?? "").matchAll(/(\d+)d\d+/gi)].reduce((n, m) => n + Number(m[1]), 0);
const signed = n => `${n < 0 ? "−" : "+"} ${Math.abs(n)}`;

/** "2d6+2: [4, 3] + 2 = 9" */
export function describeRoll(r) {
  const dice = r.dice?.length ? `[${r.dice.join(", ")}]` : "";
  const flat = r.flat ? `${dice ? " " : ""}${dice ? signed(r.flat) : r.flat}` : "";
  return `${r.formula}: ${dice}${flat} = ${r.total}`;
}

/**
 * lines for one hit: the roll(s), anything that changed it, and the result.
 * damage = { rolls: [{formula, dice, flat, total}], total, final, clamped }, sources = [{ label, value }] for the formula.
 */
export function damageBreakdown(damage, { critBonus, rending, sources } = {}) {
  if (!damage?.rolls?.length) return [];
  const lines = [];
  const [a, b] = damage.rolls;
  if (sources?.length > 1) lines.push(`Formula ${a.formula} = ${sources.map(s => `${s.label} ${s.value}`).join(", ")}`);
  if (b) lines.push(`Aimed (advantage), two rolls: ${describeRoll(a)} | ${describeRoll(b)}. Kept the higher: ${damage.total}`);
  else lines.push(describeRoll(a));
  if (rending && a.dice.length > nominalDice(a.formula)) lines.push(`Rending: ${a.dice.length - nominalDice(a.formula)} extra die rolled on max results`);
  if (damage.clamped) lines.push("Can't go below 0");
  if (critBonus === "double") lines.push(`Critical: ×2 = ${damage.final}`);
  else if (critBonus === "armor") lines.push("Critical: ignores armor (damage not doubled)");
  return lines;
}

export const breakdownHtml = lines => (lines.length ? `<span class="dmg-src">${lines.map(esc).join("<br>")}</span>` : "");
