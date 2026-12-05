import { getCatalog } from "./gear/catalog.mjs";
import { tagList } from "./gear/display.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
import { computeModifiers, resolveAttack } from "./attack.mjs";
import { promptAttack } from "./apps/attack-dialog.mjs";
import { breakdownHtml, damageBreakdown } from "./breakdown.mjs";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => (n >= 0 ? `+${n}` : `${n}`);

/** Tags whose effects matter when a hit lands. Their rules text shows on the chat card. */
const CARD_TAGS = new Set(["antipersonnel", "antiarmor", "rending", "rupture", "incendiary", "shock", "sleep", "knockback", "flame", "disrupting", "lessLethal".toLowerCase(),
  "explosive", "area", "cone", "energy", "shallow", "flash", "gas", "overcharge", "powerattack", "linked", "finesse"]);

const OUTCOME_TEXT = {
  none: "No jam (8+). The attack goes ahead.",
  minor: "Minor malfunction: spend a Half Action to clear it before firing again. Weapon condition −1.",
  major: "Major malfunction: spend a Full Action to clear it before firing again. Weapon condition −1.",
  broken: "Weapon broken: it can't be used again until repaired outside combat."
};

/** Debug switches kept on the actor: next attack malfunctions / crits, and lifting the dual wield limit. */
export const debugOf = actor => ({ malfunction: false, crit: false, ignoreDualLimit: false, ...(actor.getFlag?.("ranger", "debug") ?? {}) });

/** opts.dual = { label, hands } when this is one half of a dual wield attack. */
export async function rollWeaponAttack(actor, item, opts = {}) {
  const sys = actor.system, d = sys.derived;
  if (item.system.broken) { ui.notifications.warn(`${item.name} is broken and must be repaired before it can fire.`); return false; }
  if ((item.system.reloadProgress ?? 0) > 0) { ui.notifications.warn(`${item.name} is mid-reload. Finish reloading before firing.`); return false; }
  const catalog = await getCatalog();
  const info = weaponInfo(item, { body: sys.attrs.body, powered: !!sys.powered });

  const target = game.user.targets.first();
  const actorData = { weaponSkills: d.weaponSkills, meleePen: d.meleePen };
  const preset = opts.dual ? { title: `Dual wield ${opts.dual.label}: ${info.name}`, label: `Dual wield ${opts.dual.label}`, hands: opts.dual.hands, attackType: "full" } : null;
  const o = await promptAttack(info, { actor: actorData, defaultEvasion: target?.actor?.system?.derived?.evasion ?? 10, targetName: target?.name, preset });
  if (!o) return false;
  if (opts.dual) o.dualLabel = opts.dual.label;
  const mods = computeModifiers(info, actorData, o);
  if (mods.ammoSpent > info.rounds) { ui.notifications.warn(`${item.name} has only ${info.rounds} round(s) loaded.`); return false; }

  // Debug: force the natural d20 for this attack, then switch the option off again
  const dbg = debugOf(actor);
  const forced = dbg.crit ? 20 : dbg.malfunction ? 1 : null;
  if (forced !== null) {
    mods.notes.push(`Debug: natural roll forced to ${forced}.`);
    await actor.setFlag("ranger", "debug", { ...dbg, crit: false, malfunction: false });
  }

  const rolls = [];
  const evaluate = async formula => { const r = await new Roll(formula).evaluate(); rolls.push(r); return r; };
  const res = await resolveAttack({
    info, mods, o,
    rollNat: async mode => forced ?? (await evaluate(mode === "adv" ? "2d20kh" : mode === "dis" ? "2d20kl" : "1d20")).dice[0].total,
    rollDamage: async (formula, { rending, advantage }) => {
      const f = rending ? formula.replace(/(\d+)d(\d+)/g, "$1d$2x") : formula; // Rending: max dice explode
      const one = async () => {
        const r = await evaluate(f);
        const dice = r.dice.flatMap(d => (d.results ?? [d.total]).map(x => (typeof x === "number" ? x : x.result)));
        return { formula, dice, flat: r.total - dice.reduce((n, x) => n + x, 0), total: r.total };
      };
      const rolls = [await one()];
      if (advantage) rolls.push(await one());
      const best = Math.max(...rolls.map(r => r.total));
      return { total: Math.max(0, best), clamped: best < 0, rolls, detail: rolls.map(r => r.total).join(" / ") };
    },
    rollMalfunction: async inf => (await evaluate(`1d8 + ${inf.condition + inf.reliable}`)).total,
    rollDrift: async () => {
      const dir = (await evaluate("1d2")).total, spaces = (await evaluate("2d4")).total;
      return { direction: dir, spaces };
    }
  });

  // Ammo and upkeep
  const update = {};
  if (res.ammoSpent) update["system.rounds"] = Math.max(0, info.rounds - res.ammoSpent);
  const mo = res.malfunction?.outcome;
  if (mo === "minor" || mo === "major" || mo === "broken") update["system.condition"] = info.condition - 1;
  if (mo === "broken") update["system.broken"] = true;
  if (Object.keys(update).length) await item.update(update);

  const tags = tagList(info.stats, catalog).filter(t => CARD_TAGS.has(t.name.toLowerCase().replace(/[^a-z]/g, "")));
  const left = update["system.rounds"] ?? info.rounds;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: buildCard({ item, info, mods, o, res, tags, left, target }),
    rolls,
    flags: { ranger: { attack: attackRecord({ item, info, mods, o, res, tags, actor }) } }
  });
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
        n, hit: !!s.hit, damage: s.hit && s.damage ? s.damage.final : null, pen: s.pen ?? 0, ignoreArmor: s.critBonus === "armor",
        source: s.hit && s.damage ? damageBreakdown(s.damage, { critBonus: s.critBonus, rending: info.rending, sources: info.damageSources }) : []
      });
    });
  }
  return {
    item: item.id, actor: actor.name,
    weapon: {
      name: item.name, melee: o.mode === "melee",
      antiPersonnel: info.antiPersonnel, antiArmor: info.antiArmor, disrupting: info.disrupting, flame: info.flame, shallow: info.shallow, rupture: info.rupture,
      notes: tags.filter(t => CHECK_BY_HAND.test(t.name)).map(t => ({ name: t.name, effect: t.effect }))
    },
    shots
  };
}

function buildCard({ item, info, mods, o, res, tags, left, target }) {
  const type = (o.attackType === "full" ? "Full attack" : "Quick attack") + (o.dualLabel ? ` · dual wield ${o.dualLabel}` : "");
  const modeTag = mods.mode === "adv" ? " · advantage" : mods.mode === "dis" ? " · disadvantage" : "";
  const parts = mods.parts.map(p => `${esc(p.label)} ${fmt(p.value)}`).join(", ");
  let html = `<div class="ranger-attack-card"><header><strong>${esc(item.name)}</strong><span>${type}${o.aim === "acc" ? ", aimed" : o.aim === "dmg" ? ", aimed (damage)" : ""}</span></header>`;
  html += `<p class="tohit">1d20 ${fmt(mods.flat)} vs evasion ${mods.evasion}${modeTag}${target ? ` <em>(${esc(target.name)})</em>` : ""}<br><small>${parts}</small></p>`;
  for (const n of mods.notes) html += `<p class="note">${esc(n)}</p>`;
  if (info.ammo?.changes) html += `<p class="ammo-line">Ammo: <strong>${esc(info.ammo.name)}</strong></p>`;

  if (res.autoMiss) html += `<p class="banner miss">Automatic miss: ${esc(res.autoMiss)}.</p>`;
  if (res.dud) html += `<p class="banner miss">Dud: it malfunctioned and does not explode.</p>`;
  if (res.malfunction) {
    const m = res.malfunction;
    html += `<p class="banner ${m.outcome === "none" ? "note" : "bad"}"><strong>Natural ${m.nat}</strong> (jams on ${m.threshold} or lower). Malfunction roll ${m.total}: ${OUTCOME_TEXT[m.outcome]}${m.outcome !== "none" ? " All intended ammo is lost." : ""}</p>`;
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
          dmg = `<strong>${s.damage.final}</strong>${breakdownHtml(damageBreakdown(s.damage, { critBonus: s.critBonus, rending: info.rending, sources: info.damageSources }))}`;
        }
        html += `<tr><td>${n}</td><td>${roll}</td><td>${badge}</td><td>${dmg}</td><td>${s.hit ? s.pen : "–"}</td></tr>`;
      });
    }
    html += `</tbody></table>`;
    const hits = res.slots.flatMap(s => s.shots).filter(s => s.hit).length;
    html += `<p class="sum">${hits} hit${hits === 1 ? "" : "s"}${info.damage ? `, <strong>${total}</strong> total damage` : ""}. Damage goes to Shield, then Armor, then HP, and Penetration is checked against Armor Rating.</p>`;
    if (res.drift) html += `<p class="banner miss">Missed: it drifts ${res.drift.spaces} space${res.drift.spaces === 1 ? "" : "s"} ${res.drift.direction === 1 ? "past the target" : "short of the target"}, then explodes.</p>`;
  }
  if (tags.length) html += `<div class="tags">${tags.map(t => `<span class="chip" data-tooltip="${esc(t.effect)}">${esc(t.name)}</span>`).join("")}</div>`;
  if (info.capMax != null && o.mode !== "melee") html += `<p class="ammo">Ammo: ${res.ammoSpent} spent, ${left} / ${info.capMax} left.</p>`;
  if (res.slots.some(s => s.shots.some(x => x.hit && x.damage))) {
    html += `<div class="gm-only resolve-row"><button type="button" data-ranger-resolve>Resolve privately (GM)</button></div>`;
  }
  return html + "</div>";
}
