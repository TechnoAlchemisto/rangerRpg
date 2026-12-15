import { option, averageDamage } from "./options.mjs";
import { getCatalog } from "./gear/catalog.mjs";
import { tagList } from "./gear/display.mjs";
import { isDepleted, spendGrenade } from "./grenade.mjs";
import { isBroken } from "./gear/condition.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
import { computeModifiers, resolveAttack } from "./attack.mjs";
import { promptAttack } from "./apps/attack-dialog.mjs";
import { damageBreakdown, damageNumber } from "./breakdown.mjs";
import { certsForAttack, costLine } from "./certs.mjs";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => (n >= 0 ? `+${n}` : `${n}`);

/** Tags whose effects matter when a hit lands. Their rules text shows on the chat card. */
const CARD_TAGS = new Set(["antipersonnel", "antiarmor", "rending", "rupture", "incendiary", "shock", "sleep", "knockback", "flame", "disrupting", "lessLethal".toLowerCase(),
  "explosive", "area", "cone", "energy", "shallow", "flash", "gas", "overcharge", "powerattack", "mindist", "mindistance", "linked", "finesse"]);


/** Debug switches kept on the actor: next attack malfunctions / crits, and lifting the dual wield limit. */
export const debugOf = actor => ({ malfunction: false, crit: false, ignoreDualLimit: false, suppressLoad: false, suppressClumsy: false, suppressLevelUp: false, ...(actor.getFlag?.("ranger", "debug") ?? {}) });

/** opts.dual = { label, hands } when this is one half of a dual wield attack. */
export async function rollWeaponAttack(actor, item, opts = {}) {
  const sys = actor.system, d = sys.derived;
  if (isBroken(item)) { ui.notifications.warn(`${item.name} is broken and must be repaired before it can fire.`); return false; }
  if (item.system.jam) { ui.notifications.warn(`${item.name} is jammed. Resolve the ${item.system.jam} malfunction first.`); return false; }
  if (isDepleted(info0(item, sys), item)) { ui.notifications.warn(`${item.name} is depleted. Set its quantity above 0 to throw it again.`); return false; }
  if ((item.system.reloadProgress ?? 0) > 0) { ui.notifications.warn(`${item.name} is mid-reload. Finish reloading before firing.`); return false; }
  const info = weaponInfo(item, { body: sys.attrs.body, powered: !!sys.powered });

  const target = game.user.targets.first();
  const actorData = { weaponSkills: d.weaponSkills, meleePen: d.meleePen, exoticCrit: d.exoticCrit };
  const preset = opts.dual ? { title: `Dual wield ${opts.dual.label}: ${info.name}`, label: `Dual wield ${opts.dual.label}`, hands: opts.dual.hands, attackType: "full", inherit: opts.dual.carry?.prev } : null;
  const owned = actor.items.filter(i => i.type === "certification").map(i => ({ name: i.name, ...i.system }));
  const certHints = certsForAttack(owned, info).map(c => ({ name: c.name, used: !!c.used && !!String(c.limit ?? "").trim(), line: costLine(c), text: c.description }));
  const o = await promptAttack(info, { actor: actorData, defaultEvasion: target?.actor?.system?.derived?.evasion ?? 10, targetName: target?.name, preset, certHints });
  if (!o) return false;
  if (opts.dual) { o.dualLabel = opts.dual.label; if (opts.dual.carry) opts.dual.carry.prev = o; }
  return executeAttack(actor, item, o, { targetName: target?.name });
}

const info0 = (item, sys) => weaponInfo(item, { body: sys.attrs.body, powered: !!sys.powered });

/** After a malfunction roll of 8+ ("no malfunction"), the attack carries on with the same natural rolls. */
export async function resumeAttack(actor, item, pending) {
  return executeAttack(actor, item, pending.o, { targetName: pending.targetName, resume: { nats: pending.nats } });
}

/** Rolls a weapon's damage dice (Rending explodes max dice; Aim damage rolls twice and keeps the best). */
export function damageRoller(evaluate, actor = null) {
  return async (formula, { rending, advantage }) => {
    // Static Damage (optional rule): the average, no dice
    const avg = option("staticDamage", actor) ? averageDamage(formula) : null;
    if (avg !== null) return { total: avg, clamped: false, rolls: [{ formula, dice: [], flat: avg, total: avg, static: true }], detail: `${avg} (average)`, static: true };
    const f = rending ? formula.replace(/(\d+)d(\d+)/g, "$1d$2x") : formula;
    const one = async () => {
      const r = await evaluate(f);
      const dice = r.dice.flatMap(d => (d.results ?? [d.total]).map(x => (typeof x === "number" ? x : x.result)));
      return { formula, dice, flat: r.total - dice.reduce((n, x) => n + x, 0), total: r.total };
    };
    const rolls = [await one()];
    if (advantage) rolls.push(await one());
    const best = Math.max(...rolls.map(r => r.total));
    return { total: Math.max(0, best), clamped: best < 0, rolls, detail: rolls.map(r => r.total).join(" / ") };
  };
}

async function executeAttack(actor, item, o, { targetName = null, resume = null, reroll = false } = {}) {
  const free = !!(resume || reroll); // ammo and grenades were already paid for
  const sys = actor.system, d = sys.derived;
  const catalog = await getCatalog();
  const info = weaponInfo(item, { body: sys.attrs.body, powered: !!sys.powered });
  const target = targetName ? { name: targetName } : null;
  const actorData = { weaponSkills: d.weaponSkills, meleePen: d.meleePen, exoticCrit: d.exoticCrit };
  const mods = computeModifiers(info, actorData, o);
  if (!free && mods.ammoSpent > info.rounds) { ui.notifications.warn(`${item.name} has only ${info.rounds} round(s) loaded.`); return false; }

  // Debug: force the natural d20 for this attack, then switch the option off again
  let forced = null;
  if (!free) {
    const dbg = debugOf(actor);
    forced = dbg.crit ? 20 : dbg.malfunction ? 1 : null;
    if (forced !== null) {
      mods.notes.push(`Debug: natural roll forced to ${forced}.`);
      await actor.setFlag("ranger", "debug", { ...dbg, crit: false, malfunction: false });
    }
  }

  const rolls = [];
  const evaluate = async formula => { const r = await new Roll(formula).evaluate(); rolls.push(r); return r; };
  const res = await resolveAttack({
    info, mods, o, resume,
    rollNat: async mode => forced ?? (await evaluate(mode === "adv" ? "2d20kh" : mode === "dis" ? "2d20kl" : "1d20")).dice[0].total,
    rollDamage: damageRoller(evaluate, actor),
    rollDrift: async () => {
      const dir = (await evaluate("1d2")).total, spaces = (await evaluate("2d4")).total;
      return { direction: dir, spaces };
    }
  });

  // Ammo is spent when the attack is made (a malfunction loses all of it too). A resumed attack already paid.
  let left = info.rounds;
  if (!free && res.ammoSpent) {
    left = Math.max(0, info.rounds - res.ammoSpent);
    await item.update({ "system.rounds": left });
  }

  const tags = tagList(info.stats, catalog).filter(t => CARD_TAGS.has(t.name.toLowerCase().replace(/[^a-z]/g, "")));
  const ranger = { attack: attackRecord({ item, info, mods, o, res, tags, actor }) };
  // A missed attack can be rerolled by spending a Luck point, by whoever made it
  const missed = !res.autoMiss && !res.slots.some(s => s.shots.some(x => x.hit));
  const canReroll = missed;
  if (canReroll) ranger.reroll = { actor: actor.id, item: item.id, o, targetName, user: game.user.id, used: false };
  if (res.drift && info.damage) ranger.drift = { rolled: false, pen: mods.pen };
  if (res.malfunction?.pending) ranger.pending = { actor: actor.id, item: item.id, o, nats: res.malfunction.nats, targetName, rolled: false };
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: buildCard({ item, info, mods, o, res, tags, left, target, resumed: !!resume, rerolled: reroll, canReroll }),
    rolls,
    flags: { ranger }
  });
  if (o.mode === "thrown" && info.grenade && !free) await spendGrenade(actor, item);
  return true;
}

/** What the GM needs to resolve this attack later. Stored in message flags, never parsed from the HTML. */
const CHECK_BY_HAND = /^(explosive|shock|incendiary|knockback|less-?lethal|sleep|gas|overcharge|shallow)/i;
function attackRecord({ item, info, mods, o, res, tags, actor }) {
  const shots = [];
  let n = 0;
  for (let k = 0; k < mods.pulls; k++) {
    res.slots.forEach(slot => {
      const s = slot.shots[k];
      n++;
      shots.push({
        n, hit: !!s.hit, damage: s.hit && s.damage ? s.damage.final : null, pen: s.pen ?? 0, critBonus: s.critBonus ?? null, aimed: (s.damage?.rolls?.length ?? 1) > 1, rerolled: false, bodyPen: o.mode === "melee" && !info.finesse ? Math.max(0, mods.pen - info.pen) : 0, ignoreArmor: s.critBonus === "armor",
        source: s.hit && s.damage ? damageBreakdown(s.damage, { critBonus: s.critBonus, rending: info.rending, sources: info.damageSources }) : []
      });
    });
  }
  return {
    item: item.id, actor: actor.name, actorId: actor.id, user: game.user.id,
    weapon: {
      name: item.name, melee: o.mode === "melee",
      antiPersonnel: info.antiPersonnel || (o.attackType === "full" && info.powerAttack) || !!mods.overcharged, powerAttack: !!info.powerAttack && o.attackType === "full", antiArmor: info.antiArmor, disrupting: info.disrupting, flame: info.flame, shallow: info.shallow, rupture: info.rupture,
      notes: tags.filter(t => CHECK_BY_HAND.test(t.name)).map(t => ({ name: t.name, effect: t.effect }))
    },
    shots
  };
}

const rerollDamageButton = n => ` <button type="button" class="reroll-dmg" data-ranger-reroll-damage data-shot="${n}" data-tooltip="Spend 1 Luck to reroll this damage roll. Only the player who made the attack can.">⟳</button>`;

/** The saves and effects that depend on a tag's number, spelled out with that number (they are checked by hand). */
const HIT_EFFECTS = [
  [/^incendiary/i, n => `Incendiary ${n}: unshielded targets hit make a DC ${n} Agility save or catch fire (1d8 each turn).`],
  [/^shock/i, n => `Shock ${n}: when HP damage is dealt, the target makes a DC ${n} Body check. On a fail they lose a half action; a second fail this turn or the next incapacitates them.`],
  [/^sleep/i, n => `Sleep ${n}: when HP damage is dealt, the target makes a DC ${n} Body check. On a fail they fall unconscious at the start of your next turn; on a success they lose a half action.`],
  [/^knockback/i, n => `Knockback ${n}: a hit to armor or HP knocks the target back ${n} space${n === "1" ? "" : "s"}. Hitting a wall or cover does 1d4 direct to HP.`]
];
export function hitEffectLines(tags, res) {
  if (!res.slots?.some(s => s.shots.some(x => x.hit))) return "";
  return tags.flatMap(t => {
    const n = String(t.name).match(/(\d+)/)?.[1];
    const hit = n && HIT_EFFECTS.find(([re]) => re.test(t.name));
    return hit ? [`<p class="note">${esc(hit[1](n))}</p>`] : [];
  }).join("");
}

function buildCard({ item, info, mods, o, res, tags, left, target, resumed = false, rerolled = false, canReroll = false }) {
  const type = (o.attackType === "full" ? "Full attack" : "Quick attack") + (o.dualLabel ? ` · dual wield ${o.dualLabel}` : "");
  const modeTag = mods.mode === "adv" ? " · advantage" : mods.mode === "dis" ? " · disadvantage" : "";
  const parts = mods.parts.map(p => `${esc(p.label)} ${fmt(p.value)}`).join(", ");
  let html = `<div class="ranger-attack-card"><header><strong>${esc(item.name)}</strong><span>${type}${o.aim === "acc" ? ", aimed" : o.aim === "dmg" ? ", aimed (damage)" : ""}</span></header>`;
  html += `<p class="tohit">1d20 ${fmt(mods.flat)} vs evasion ${mods.evasion}${modeTag}${target ? ` <em>(${esc(target.name)})</em>` : ""}<br><small>${parts}</small></p>`;
  for (const n of mods.notes) html += `<p class="note">${esc(n)}</p>`;
  if (info.ammo?.changes) html += `<p class="ammo-line">Ammo: <strong>${esc(info.ammo.name)}</strong></p>`;

  if (res.autoMiss) html += `<p class="banner miss">Automatic miss: ${esc(res.autoMiss)}.</p>`;
  if (res.autoMiss && res.drift && info.damage) html += `<div class="drift-row"><button type="button" data-ranger-drift-damage data-tooltip="It still blows up where it lands: roll its damage.">Roll explosion damage</button></div>`;
  if (res.autoMiss && res.drift) html += `<p class="banner miss">It drifts ${res.drift.spaces} space${res.drift.spaces === 1 ? "" : "s"} ${res.drift.direction === 1 ? "past the target" : "short of the target"}, then explodes.</p>`;
  if (res.dud) html += `<p class="banner miss">Dud: it malfunctioned and does not explode.</p>`;
  if (rerolled) html += `<p class="banner note">Rerolled with Luck.</p>`;
  if (canReroll) html += `<div class="reroll-row"><button type="button" data-ranger-reroll data-tooltip="Spend 1 Luck to reroll this missed attack. Only the player who made it can.">Reroll with Luck</button></div>`;
  if (resumed) html += `<p class="banner note">No malfunction: the attack goes ahead.</p>`;
  if (res.malfunction?.pending) {
    const m = res.malfunction;
    const bonus = m.bonus ? ` ${m.bonus > 0 ? "+" : "−"} ${Math.abs(m.bonus)}` : "";
    html += `<p class="banner bad"><strong>Natural ${m.nat}</strong> (jams on ${m.threshold} or lower). Roll the malfunction table: 1d8${bonus} <small>(weapon Condition ${info.condition}${info.reliable ? `, Reliable +${info.reliable}` : ""})</small>.</p>`;
    html += `<div class="malfunction-row"><button type="button" data-ranger-malfunction>Roll malfunction</button></div>`;
  }
  if (res.crit) html += `<p class="banner crit">Critical! ${o.critChoice === "armor" ? "The first hit ignores armor (not shields)." : "The first hit's damage is doubled (not Pen)."} Every shot hits.</p>`;

  if (res.slots.length) {
    let n = 0, total = 0;
    html += `<table><thead><tr><th>Shot</th><th>Roll</th><th>Result</th><th>Damage</th><th>Pen</th></tr></thead><tbody>`;
    for (let k = 0; k < mods.pulls; k++) {
      res.slots.forEach(slot => {
        const s = slot.shots[k]; n++;
        const roll = s.total === null ? "auto" : `${s.total}${k === 0 ? ` <small>(nat ${slot.nat})</small>` : ` <small>(−${mods.recoil * k} recoil)</small>`}`;
        const badge = s.hit ? (slot.crit && k === 0 ? `<span class="badge crit">CRIT</span>` : `<span class="badge hit">Hit</span>`) : `<span class="badge miss">Miss</span>`;
        let dmg = "–";
        if (s.hit && s.damage) {
          total += s.damage.final;
          dmg = `${damageNumber(s.damage.final, damageBreakdown(s.damage, { critBonus: s.critBonus, rending: info.rending, sources: info.damageSources }))}${rerollDamageButton(n)}`;
        }
        html += `<tr><td>${n}</td><td>${roll}</td><td>${badge}</td><td>${dmg}</td><td>${s.hit ? s.pen : "–"}</td></tr>`;
      });
    }
    html += `</tbody></table>`;
    const hits = res.slots.flatMap(s => s.shots).filter(s => s.hit).length;
    html += `<p class="sum">${hits} hit${hits === 1 ? "" : "s"}${info.damage ? `, <strong>${total}</strong> total damage` : ""}. Damage goes to Shield, then Armor, then HP, and Penetration is checked against Armor Rating.</p>`;
    if (res.drift && info.damage) html += `<div class="drift-row"><button type="button" data-ranger-drift-damage data-tooltip="It still blows up where it lands: roll its damage.">Roll explosion damage</button></div>`;
    if (res.drift) html += `<p class="banner miss">Missed: it drifts ${res.drift.spaces} space${res.drift.spaces === 1 ? "" : "s"} ${res.drift.direction === 1 ? "past the target" : "short of the target"}, then explodes.</p>`;
  }
  html += hitEffectLines(tags, res);
  if (tags.length) html += `<div class="tags">${tags.map(t => `<span class="chip" data-tooltip="${esc(t.effect)}">${esc(t.name)}</span>`).join("")}</div>`;
  if (info.capMax != null && o.mode !== "melee") html += `<p class="ammo">Ammo: ${res.ammoSpent} spent, ${left} / ${info.capMax} left.</p>`;
  if (res.slots.some(s => s.shots.some(x => x.hit && x.damage))) {
    html += `<div class="gm-only resolve-row"><button type="button" data-ranger-resolve>Resolve privately (GM)</button></div>`;
  }
  return html + "</div>";
}

/** "Reroll with Luck" on a missed attack card: only the one who rolled it, and it costs 1 Luck. */
export async function rerollWithLuck(message, button) {
  const r = message.getFlag("ranger", "reroll");
  if (!r || r.used) return;
  if (game.user.id !== r.user) return ui.notifications.warn("Only the player who made this attack can reroll it.");
  const actor = game.actors.get(r.actor), item = actor?.items.get(r.item);
  if (!actor || !item) return ui.notifications.warn("That weapon or character can't be found any more.");
  const luck = actor.system.luck ?? 0;
  if (luck < 1) return ui.notifications.warn(`${actor.name} has no Luck left.`);

  // lock the old card first so a double click can't spend twice
  await message.setFlag("ranger", "reroll", { ...r, used: true });
  const p = message.getFlag("ranger", "pending");
  if (p && !p.rolled) await message.setFlag("ranger", "pending", { ...p, rolled: true });
  if (button) { button.disabled = true; button.textContent = "Rerolled"; }
  await actor.update({ "system.luck": luck - 1 });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><strong>${esc(actor.name)}</strong> spends a Luck to reroll the missed attack with <em>${esc(item.name)}</em>. Luck: ${luck - 1}.</p>`
  });
  const ok = await executeAttack(actor, item, r.o, { targetName: r.targetName, reroll: true });
  if (ok === false) { // couldn't roll again (jammed, broken...): give the Luck back
    await actor.update({ "system.luck": luck });
    await message.setFlag("ranger", "reroll", { ...r, used: false });
  }
}

/** The card for a rerolled damage roll: one hit, with its own Resolve button. */
function damageRerollCard({ item, info, n, shot, label = null }) {
  return `<div class="ranger-attack-card"><header><strong>${esc(item.name)}</strong><span>${label ?? `Damage reroll (hit ${n})`}</span></header>
    <table><thead><tr><th>Damage</th><th>Pen</th></tr></thead><tbody><tr><td>${damageNumber(shot.damage.final, damageBreakdown(shot.damage, { critBonus: shot.critBonus, rending: info.rending, sources: info.damageSources }))}${rerollDamageButton(1)}</td><td>${shot.pen}</td></tr></tbody></table>
    <div class="gm-only resolve-row"><button type="button" data-ranger-resolve>Resolve privately (GM)</button></div></div>`;
}

/** "⟳" on one hit's damage: spend 1 Luck and roll that damage again. Only the player who made the attack. */
export async function rerollDamageWithLuck(message, n, button) {
  const data = message.getFlag("ranger", "attack");
  const shot = data?.shots?.find(s => s.n === n);
  if (!shot || shot.rerolled || !shot.hit || shot.damage == null) return;
  if (game.user.id !== data.user) return ui.notifications.warn("Only the player who made this attack can reroll its damage.");
  if ((message.getFlag("ranger", "applied") ?? {})[n]) return ui.notifications.warn("That hit has already been resolved against a creature.");
  const actor = game.actors.get(data.actorId), item = actor?.items.get(data.item);
  if (!actor || !item) return ui.notifications.warn("That weapon or character can't be found any more.");
  const luck = actor.system.luck ?? 0;
  if (luck < 1) return ui.notifications.warn(`${actor.name} has no Luck left.`);

  // lock the old hit first so a double click can't spend twice
  const mark = v => data.shots.map(s => (s.n === n ? { ...s, rerolled: v } : s));
  await message.setFlag("ranger", "attack", { ...data, shots: mark(true) });
  if (button) { button.disabled = true; button.textContent = "Rerolled"; }
  await actor.update({ "system.luck": luck - 1 });

  const sys = actor.system;
  const info = weaponInfo(item, { body: sys.attrs.body, powered: !!sys.powered });
  const rolls = [];
  const evaluate = async f => { const r = await new Roll(f).evaluate(); rolls.push(r); return r; };
  const dmg = await damageRoller(evaluate, actor)(info.damage, { rending: info.rending, advantage: !!shot.aimed });
  const damage = { ...dmg, final: shot.critBonus === "double" ? dmg.total * 2 : dmg.total };
  const fresh = { n: 1, hit: true, damage: damage.final, pen: shot.pen, bodyPen: shot.bodyPen, ignoreArmor: shot.ignoreArmor, critBonus: shot.critBonus, aimed: shot.aimed, rerolled: false,
    source: damageBreakdown(damage, { critBonus: shot.critBonus, rending: info.rending, sources: info.damageSources }) };
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: damageRerollCard({ item, info, n, shot: { damage, pen: shot.pen, critBonus: shot.critBonus } }),
    rolls,
    flags: { ranger: { attack: { ...data, shots: [fresh] } } }
  });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><strong>${esc(actor.name)}</strong> spends a Luck to reroll the damage of hit ${n} with <em>${esc(item.name)}</em> (${shot.damage} → ${damage.final}). Luck: ${luck - 1}.</p>`
  });
}

/** "Roll explosion damage" on a drifting grenade: it still blows up, so roll its damage as a hit. */
export async function rollDriftDamage(message, button) {
  const d = message.getFlag("ranger", "drift"), data = message.getFlag("ranger", "attack");
  if (!d || d.rolled || !data) return;
  const actor = game.actors.get(data.actorId), item = actor?.items.get(data.item);
  if (!actor || !item) return ui.notifications.warn("That weapon or character can't be found any more.");
  if (!game.user.isGM && !actor.isOwner) return;
  await message.setFlag("ranger", "drift", { ...d, rolled: true });
  if (button) { button.disabled = true; button.textContent = "Rolled"; }

  const sys = actor.system, info = weaponInfo(item, { body: sys.attrs.body, powered: !!sys.powered });
  const rolls = [];
  const evaluate = async f => { const r = await new Roll(f).evaluate(); rolls.push(r); return r; };
  const dmg = await damageRoller(evaluate, actor)(info.damage, { rending: info.rending, advantage: false });
  const damage = { ...dmg, final: dmg.total };
  const shot = { n: 1, hit: true, damage: damage.final, pen: d.pen, bodyPen: 0, ignoreArmor: false, critBonus: null, aimed: false, rerolled: false,
    source: damageBreakdown(damage, { critBonus: null, rending: info.rending, sources: info.damageSources }) };
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: damageRerollCard({ item, info, n: 1, label: "Explosion damage", shot: { damage, pen: d.pen, critBonus: null } }),
    rolls,
    flags: { ranger: { attack: { ...data, user: game.user.id, shots: [shot] } } }
  });
}
