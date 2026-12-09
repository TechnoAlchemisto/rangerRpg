import { promptRoll } from "./roll-prompt.mjs";
import { esc } from "./util.mjs";

const { DialogV2 } = foundry.applications.api;

/** Endure and Critical Condition. The rules are pure functions; the rest asks the player and posts to chat. */

/** Can this character Endure? Not once in Critical Condition, and not at or below the negative of their Max HP. */
export const canEndure = ({ hp, maxHP, critical }) => !critical && !(hp <= -maxHP);

/** What Endure does: take a Wound and heal half your Max HP (rounded up). Taking a Wound past the maximum kills. */
export function endurePlan({ hp, maxHP, wounds, maxWounds }) {
  const heal = Math.ceil(maxHP / 2);
  return { heal, hp: hp + heal, wounds: wounds + 1, dies: wounds + 1 > maxWounds };
}

/** The Body check DC at the start of each of your turns in Critical Condition. */
export const survivalDC = wounds => 6 + 2 * wounds;

/** "crawl" on 20+, "success" at or over the DC, "failure" under it. (A 20+ that doesn't beat the DC still fails.) */
export const survivalOutcome = (total, dc) => (total < dc ? "failure" : total >= 20 ? "crawl" : "success");

/** The sheet's view of all this. */
export function downState(system, derived) {
  const hp = system.health.hp.value, maxHP = derived.maxHP, wounds = system.health.wounds, maxWounds = derived.maxWounds;
  const dead = !!system.dead, critical = !!system.critical && hp <= 0 && !dead;
  const down = !dead && (hp <= 0 || critical);
  return {
    dead, critical, down,
    canEndure: canEndure({ hp, maxHP, critical }),
    skull: maxWounds > 0 && wounds >= maxWounds,
    dc: survivalDC(wounds)
  };
}

const say = (actor, html) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="ranger-resolve-card crit-card">${html}</div>` });

async function dies(actor, why) {
  await actor.update({ "system.dead": true, "system.critical": false });
  await say(actor, `<p>💀 <strong>${esc(actor.name)}</strong> ${esc(why)} and dies.</p>`);
}

/** At 0 HP or below: the player chooses to Endure or to collapse into Critical Condition. */
export async function endureOrCollapse(actor) {
  const s = actor.system, d = s.derived, h = s.health;
  const state = downState(s, d);
  if (state.dead || state.critical || h.hp.value > 0) return;
  const plan = endurePlan({ hp: h.hp.value, maxHP: d.maxHP, wounds: h.wounds, maxWounds: d.maxWounds });
  const can = state.canEndure;
  const choice = await DialogV2.wait({
    window: { title: `${actor.name}: Endure or collapse` },
    classes: ["ranger-roll"],
    content: `<div class="roll-prompt"><p>Your HP is <strong>${h.hp.value}</strong>. You can keep fighting or fall.</p>
      <p class="hint"><strong>Endure:</strong> take a Wound (${h.wounds} → ${h.wounds + 1} of ${d.maxWounds}) and heal ${plan.heal} HP (to ${plan.hp}).${plan.dies ? " <strong>That is one Wound too many: you would die.</strong>" : ""}</p>
      <p class="hint"><strong>Collapse:</strong> go into Critical Condition. You can't act, and you make a Survival Test (a Body check) at the start of each of your turns to hold on.</p>
      ${can ? "" : `<p class="hint"><strong>You can't Endure:</strong> your HP is at or below −${d.maxHP}.</p>`}</div>`,
    rejectClose: false,
    buttons: [
      { action: "endure", label: "Endure", icon: "fa-solid fa-heart-pulse", default: can, disabled: !can, callback: () => "endure" },
      { action: "collapse", label: "Collapse", icon: "fa-solid fa-person-falling", default: !can, callback: () => "collapse" },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (ev, dialog) => { if (!can) dialog.element.querySelector("[data-action=endure]")?.setAttribute("disabled", ""); }
  });
  if (choice === "endure" && can) {
    if (plan.dies) return dies(actor, "has no Wounds left to take");
    await actor.update({ "system.health.hp.value": plan.hp, "system.health.wounds": plan.wounds });
    await say(actor, `<p><strong>${esc(actor.name)}</strong> grits their teeth and endures: they stay in the fight and take 1 Wound (${plan.wounds} of ${d.maxWounds}), healing ${plan.heal} HP to ${plan.hp}.</p>`);
  } else if (choice === "collapse") {
    await actor.update({ "system.critical": true });
    await say(actor, `<p><strong>${esc(actor.name)}</strong> collapses into <strong>Critical Condition</strong>. They can't act, and must pass a Survival Test (Body, DC ${survivalDC(h.wounds)}) at the start of each of their turns.</p>`);
  }
}

/** The start of one of your turns in Critical Condition: Body check against 6 + 2 per Wound. */
export async function survivalTest(actor) {
  const s = actor.system, d = s.derived, h = s.health;
  if (!s.critical || s.dead) return;
  const dc = survivalDC(h.wounds), body = s.attrs.body, kept = s.critBonus ?? 0;
  const r = await promptRoll({ title: `${actor.name}: Survival Test`, base: body + kept, parts: kept ? [{ label: "Body", value: body }, { label: "Kept it together", value: kept }] : [], hint: `Body check against DC ${dc} (6 + 2 per Wound, you have ${h.wounds}).` });
  if (!r) return;
  const n = r.mode === "adv" ? 4 : r.mode === "dis" ? 2 : 3;
  const mod = body + kept + r.bonus;
  const roll = await new Roll(`${n}d6 ${mod < 0 ? "-" : "+"} ${Math.abs(mod)}`).evaluate();
  const outcome = survivalOutcome(roll.total, dc);
  const note = { failure: "Failure: they take a Wound.", success: "Success: nothing happens.", crawl: "20 or more!" }[outcome];
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Survival Test (Body, DC ${dc}): ${roll.total}. ${note}` });
  if (kept) await actor.update({ "system.critBonus": 0 });
  if (outcome === "failure") {
    if (h.wounds + 1 > d.maxWounds) return dies(actor, "fails the Survival Test with no Wounds left");
    await actor.update({ "system.health.wounds": h.wounds + 1 });
    await say(actor, `<p><strong>${esc(actor.name)}</strong> fails the Survival Test and takes a Wound (${h.wounds + 1} of ${d.maxWounds}).</p>`);
  } else if (outcome === "crawl") {
    const pick = await DialogV2.wait({
      window: { title: `${actor.name}: 20 or more` }, classes: ["ranger-roll"], rejectClose: false,
      content: `<div class="roll-prompt"><p>You rolled ${roll.total}. Crawl 1 tile, or try to keep it together for +1 on your next Survival Test?</p></div>`,
      buttons: [
        { action: "crawl", label: "Crawl 1 tile", callback: () => "crawl" },
        { action: "keep", label: "Keep it together (+1 next test)", default: true, callback: () => "keep" }
      ]
    });
    if (pick === "keep") await actor.update({ "system.critBonus": 1 });
    await say(actor, `<p><strong>${esc(actor.name)}</strong> passes the Survival Test with ${roll.total} and ${pick === "keep" ? "keeps it together (+1 to the next Survival Test)" : "crawls 1 tile"}.</p>`);
  }
}
