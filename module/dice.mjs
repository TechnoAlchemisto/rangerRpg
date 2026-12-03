/** Dice resolution per the Combat Actions doc. */

/** adv/dis are counts. Advantage doesn't stack; extras cancel disadvantages. Two disadvantages auto-fail. */
export function resolveAdvantage(adv = 0, dis = 0) {
  const net = adv - dis;
  if (dis >= 2 && net < 0) return "autofail";
  return net > 0 ? "adv" : net < 0 ? "dis" : "normal";
}

const speaker = actor => ChatMessage.getSpeaker({ actor });
const fmt = n => (n >= 0 ? `+${n}` : `${n}`);
const tagFor = mode => (mode === "adv" ? " (advantage)" : mode === "dis" ? " (disadvantage)" : "");
const sum = extras => extras.reduce((n, e) => n + e.value, 0);
const breakdown = (mod, extras, bonus, what) =>
  ` [${[`${fmt(mod)} ${what}`, ...extras.map(e => `${fmt(e.value)} ${e.label}`), ...(bonus ? [`${fmt(bonus)} modifier`] : [])].join(", ")}]`;

/** Skill/attribute check: 3d6 + mod + bonus. Advantage adds a d6, disadvantage removes one. */
export async function check(actor, { label, mod = 0, extras = [], bonus = 0, mode = "normal" }) {
  const dice = mode === "adv" ? 4 : mode === "dis" ? 2 : 3;
  const roll = await new Roll(`${dice}d6 + @total`, { total: mod + sum(extras) + bonus }).evaluate();
  return roll.toMessage({
    speaker: speaker(actor),
    flavor: `${label} check${tagFor(mode)}${breakdown(mod, extras, bonus, "score")}`
  });
}

/** Attack roll: 1d20 + skill + bonus. Advantage/disadvantage means 2d20 keep high/low. */
export async function attack(actor, { label, skill = 0, extras = [], bonus = 0, mode = "normal" }) {
  const term = mode === "adv" ? "2d20kh" : mode === "dis" ? "2d20kl" : "1d20";
  const roll = await new Roll(`${term} + @total`, { total: skill + sum(extras) + bonus }).evaluate();
  const nat = roll.dice[0].total;
  let note = "";
  if (nat === 20) note = " <strong>Critical!</strong>";
  else if (nat === 1) note = " <strong>Natural 1: roll the malfunction table if this is a firearm.</strong>";
  return roll.toMessage({
    speaker: speaker(actor),
    flavor: `${label} attack${tagFor(mode)}${breakdown(skill, extras, bonus, "skill")}, natural ${nat}.${note}`
  });
}
