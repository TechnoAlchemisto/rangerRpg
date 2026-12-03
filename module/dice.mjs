/** Dice resolution per the Combat Actions doc. */

/** adv/dis are counts. Advantage doesn't stack; extras cancel disadvantages. Two disadvantages auto-fail. */
export function resolveAdvantage(adv = 0, dis = 0) {
  const net = adv - dis;
  if (dis >= 2 && net < 0) return "autofail";
  return net > 0 ? "adv" : net < 0 ? "dis" : "normal";
}

const speaker = actor => ChatMessage.getSpeaker({ actor });

/** Skill/attribute check: 3d6 + mod. Advantage adds a d6, disadvantage removes one. */
export async function check(actor, { label, mod = 0, adv = 0, dis = 0 }) {
  const mode = resolveAdvantage(adv, dis);
  if (mode === "autofail") {
    return ChatMessage.create({ speaker: speaker(actor), content: `<p><strong>${label}</strong>: two disadvantages, automatic failure.</p>` });
  }
  const dice = mode === "adv" ? 4 : mode === "dis" ? 2 : 3;
  const roll = await new Roll(`${dice}d6 + @mod`, { mod }).evaluate();
  const tag = mode === "adv" ? " (advantage)" : mode === "dis" ? " (disadvantage)" : "";
  return roll.toMessage({ speaker: speaker(actor), flavor: `${label} check${tag}` });
}

/** Attack roll: 1d20 + skill + extra. Advantage/disadvantage means 2d20 keep high/low. */
export async function attack(actor, { label, skill = 0, acc = 0, adv = 0, dis = 0 }) {
  const mode = resolveAdvantage(adv, dis);
  if (mode === "autofail") {
    return ChatMessage.create({ speaker: speaker(actor), content: `<p><strong>${label}</strong>: two disadvantages, automatic miss.</p>` });
  }
  const term = mode === "adv" ? "2d20kh" : mode === "dis" ? "2d20kl" : "1d20";
  const roll = await new Roll(`${term} + @skill + @acc`, { skill, acc }).evaluate();
  const nat = roll.dice[0].total;
  const tag = mode === "adv" ? " (advantage)" : mode === "dis" ? " (disadvantage)" : "";
  let note = "";
  if (nat === 20) note = " <strong>Critical!</strong>";
  else if (nat === 1) note = " <strong>Natural 1: roll the malfunction table if this is a firearm.</strong>";
  return roll.toMessage({ speaker: speaker(actor), flavor: `${label} attack${tag}, natural ${nat}.${note}` });
}
