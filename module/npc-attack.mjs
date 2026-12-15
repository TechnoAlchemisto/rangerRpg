import { computeModifiers, resolveAttack, isTracked } from "./attack.mjs";
import { resolveShots, damageUpdate } from "./damage.mjs";
import { logOutgoing } from "./damage-log.mjs";
import { damageRoller, hitEffectLines } from "./attack-roll.mjs";
import { targetFromActor } from "./take-damage.mjs";
import { spendBlastPoncho, BLAST_PONCHO_NOTE } from "./poncho.mjs";
import { activeLoadout, npcSkills, rowToWeaponInfo } from "./npc.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
import { promptAttack } from "./apps/attack-dialog.mjs";
import { promptSimpleAttack } from "./apps/npc-attack-dialog.mjs";
import { damageBreakdown, damageNumber } from "./breakdown.mjs";
import { applyVehicleHits } from "./vehicle-actions.mjs";
import { RANGER } from "./config.mjs";
import { esc, fmt } from "./util.mjs";
import { getCatalog } from "./gear/catalog.mjs";
import { withValue } from "./gear/display.mjs";

const evasionOf = actor => actor.system.derived?.evasion ?? actor.system.evasion ?? 10;

/**
 * Everyone who could be attacked, scene tokens first. A character without a token on this scene is still listed (so damage can
 * go to their sheet); a character already shown through a token isn't repeated. The attacker never appears.
 */
export function targetChoices(actor) {
  const own = new Set(actor.getActiveTokens?.().map(t => t.id) ?? []);
  const tokens = (canvas.tokens?.placeables ?? []).filter(t => t.actor && !own.has(t.id) && t.actor.id !== actor.id);
  const shown = new Set(tokens.map(t => t.actor.id));
  const others = [...(game.actors?.contents ?? game.actors ?? [])].filter(a => a.id !== actor.id && !shown.has(a.id) && ["ranger", "npc", "vehicle"].includes(a.type));
  const kind = a => (a.type === "ranger" ? "Ranger" : a.type === "vehicle" ? "Vehicle" : "Enemy");
  return {
    scene: tokens.map(t => ({ value: `t:${t.id}`, label: t.name, targeted: !!game.user.targets?.has?.(t), actor: t.actor })),
    others: others.map(a => ({ value: `a:${a.id}`, label: `${a.name} (${kind(a)}, no token here)`, targeted: false, actor: a })).sort((x, y) => x.label.localeCompare(y.label))
  };
}

/** A choice value ("t:<token id>" or "a:<actor id>") back to the actor it points at. */
const actorForChoice = v => (v.startsWith("t:") ? canvas.tokens.get(v.slice(2))?.actor : game.actors.get(v.slice(2))) ?? null;

/**
 * The "who is it attacking?" part of the attack window: the GM's targeted tokens come pre-filled, each can be swapped
 * or removed, more can be added. Returns the pieces `promptAttack` takes.
 */
function targetPicker(actor, info, previous = null) {
  const { scene, others } = targetChoices(actor);
  const again = (previous ?? []).map(t => [...scene, ...others].find(c => c.actor === t.actor || (c.actor?.uuid && c.actor.uuid === t.actor?.uuid))).filter(Boolean); // dual wield: the first attack's targets
  const targeted = again.length ? again : scene.filter(c => c.targeted);
  const opt = (c, sel) => `<option value="${esc(c.value)}" data-evasion="${evasionOf(c.actor)}" ${sel ? "selected" : ""}>${esc(c.label)}${c.targeted ? " (targeted)" : ""}</option>`;
  const options = sel => `<option value="" data-evasion="">— no target —</option>`
    + (scene.length ? `<optgroup label="In this scene">${[...scene].sort((a, b) => Number(b.targeted) - Number(a.targeted)).map(c => opt(c, sel?.value === c.value)).join("")}</optgroup>` : "")
    + (others.length ? `<optgroup label="Not on this scene">${others.map(c => opt(c, sel?.value === c.value)).join("")}</optgroup>` : "");
  const row = sel => `<div class="trow"><select name="target">${options(sel)}</select><button type="button" class="icon" data-remove aria-label="Remove target">✕</button></div>`;
  const tracked = isTracked(info, info.modes[0]);
  const extraHtml = `<div class="npc-targets">
    <p class="hint">${targeted.length ? "Your targeted tokens are filled in. Change a target with its dropdown, or add or remove others." : "No token is targeted. Pick who is being attacked, or leave it empty to roll against Evasion 10 with no Apply Damage button."} Each target is a separate attack${tracked ? " and spends ammo" : ""}, rolled against its own Evasion.</p>
    <div class="targets">${(targeted.length ? targeted : [null]).map(row).join("")}</div>
    <button type="button" data-add>+ Add target</button>
    ${tracked ? `<label class="check"><input type="checkbox" name="free"> <span>Don't spend ammo</span></label>` : ""}
  </div>`;
  const chosen = form => [...form.querySelectorAll("select[name=target]")].map(s => s.selectedOptions[0]).filter(o => o?.value);
  return {
    extraHtml,
    onRender: (root, form, sync) => {
      root.querySelector("[data-add]").addEventListener("click", () => { root.querySelector(".targets").insertAdjacentHTML("beforeend", row(null)); sync(); });
      root.addEventListener("click", ev => { const b = ev.target.closest("[data-remove]"); if (b) { b.closest(".trow").remove(); sync(); } });
    },
    evasionFor: form => Number(chosen(form)[0]?.dataset.evasion) || 10,
    defaultEvasion: Number(targeted[0] && evasionOf(targeted[0].actor)) || 10,
    collect: form => ({
      targets: [...new Set(chosen(form).map(o => o.value))].map(v => actorForChoice(v)).filter(Boolean).map(a => ({ actor: a, name: a.token?.name ?? a.name })),
      free: !!form.elements.free?.checked
    })
  };
}

export { damageUpdate };

/**
 * Make one of an NPC's attacks. It is either a weapon item the NPC carries (catalog stats, attachments, loaded ammo, its own skill
 * modifier) or an attack typed into the loadout. Both use the same attack window and rules as a character's weapon. Damage is
 * applied afterwards with the card's Apply Damage button.
 */
export async function npcAttack(actor, attackId, opts = {}) {
  const loadout = activeLoadout(actor.system);
  const item = actor.items?.get(attackId);
  const row = loadout?.attacks?.find(a => a.id === attackId);
  let info, skill = 0;
  if (item?.type === "weapon") { info = { ...weaponInfo(item), unreliable: 0, reliable: 0 }; skill = item.system.npcHit ?? 0; } // NPCs don't jam
  else if (row) info = rowToWeaponInfo(row);
  if (!info) return ui.notifications.warn("That attack can't be found.");
  if (!info.damage) return ui.notifications.warn(`${info.name} has no damage. Add a damage roll such as 1d8 + 2.`);
  const preset = opts.dual && actor.system.humanoid ? { title: `Dual wield ${opts.dual.label}: ${info.name}`, label: `Dual wield ${opts.dual.label}`, hands: opts.dual.hands, attackType: "full", inherit: opts.dual.carry?.prev } : null;

  const picker = targetPicker(actor, info, preset?.inherit?.targets);
  // humanoids get the full weapon attack window; monsters with set attacks get a short one
  const ask = actor.system.humanoid ? promptAttack : promptSimpleAttack;
  const o = await ask(info, {
    actor: { weaponSkills: npcSkills(Object.keys(RANGER.weaponSkills), skill), meleePen: 0 },
    preset, defaultEvasion: picker.defaultEvasion, extraHtml: picker.extraHtml, onRender: picker.onRender, evasionFor: picker.evasionFor, collect: picker.collect
  });
  if (!o) return false;
  if (opts.dual?.carry) opts.dual.carry.prev = o;
  if (!o.targets.length) o.targets = [{ actor: null, name: "no target" }]; // nobody picked: roll against Evasion 10, nothing to apply to

  const catalog = await getCatalog();
  let rounds = info.rounds;
  const rolls = [];
  for (const { actor: target, name } of o.targets) {
    const mods = computeModifiers(info, { weaponSkills: npcSkills(Object.keys(RANGER.weaponSkills), skill), meleePen: 0 }, { ...o, evasion: target ? evasionOf(target) : 10 });
    mods.kindRanged = false; // no malfunctions for NPCs
    const spent = o.free ? 0 : mods.ammoSpent;
    if (spent > rounds) { ui.notifications.warn(`${info.name} needs ${spent} round${spent === 1 ? "" : "s"} but has ${rounds} loaded. Reload it first.`); break; }
    const evaluate = async f => { const r = await new Roll(f).evaluate(); rolls.push(r); return r; };
    const res = await resolveAttack({
      info, mods, o,
      rollNat: async mode => (await evaluate(mode === "adv" ? "2d20kh" : mode === "dis" ? "2d20kl" : "1d20")).dice[0].total,
      rollDamage: damageRoller(evaluate, actor),
      rollDrift: async () => ({ direction: (await evaluate("1d2")).total, spaces: (await evaluate("2d4")).total })
    });
    rounds -= spent;

    // every pull that hit, in order. They are dealt when someone presses Apply Damage.
    const shots = [];
    for (const slot of res.slots) for (const s of slot.shots) if (s.hit && s.damage) shots.push({ n: shots.length + 1, damage: s.damage.final, pen: s.pen, ignoreArmor: s.critBonus === "armor" });
    const flags = { melee: o.mode === "melee", antiPersonnel: info.antiPersonnel, antiArmor: info.antiArmor, disrupting: info.disrupting, rupture: info.rupture, flame: info.flame, explosive: info.explosive, shallow: info.shallow };
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor, token: actor.token }),
      content: attackCard({ actor, target, name, info, mods, o, res, shots, left: rounds, spent, catalog }),
      rolls: [...rolls.splice(0)],
      flags: { ranger: shots.length ? { npcHit: { target: target?.uuid ?? null, attacker: actor.name, attackerId: actor.id, attack: info.name, shots, weapon: flags } } : {} }
    });
  }

  if (info.capMax != null && rounds !== info.rounds) {
    if (item) await item.update({ "system.rounds": Math.max(0, rounds) });
    else {
      const loadouts = foundry.utils.deepClone(actor.system.loadouts);
      loadouts.find(x => x.id === loadout.id).attacks.find(a => a.id === attackId).ammo = Math.max(0, rounds);
      await actor.update({ "system.loadouts": loadouts });
    }
  }
  return true;
}

/** The Apply Damage button of an attack card. */
export const applyButtonHtml = (target, name) => `<button type="button" data-ranger-apply data-tooltip="Puts this damage on ${esc(name)}'s sheet (${target.type === "vehicle" ? "Light, then Medium, then Severe armor chunk" : "Shield, then Armor, then HP"}). The GM or the sheet's owner can press it.">Apply Damage to ${esc(name)}</button>`;
const ASSIGN_BUTTON = `<button type="button" data-ranger-assign data-tooltip="GM only: this was rolled with no target (against Evasion 10). Pick who it hit, then apply the damage.">Assign target</button>`;

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

/** The roll, laid out like a character's attack card. Damage reaches the target when Apply Damage is pressed. */
function attackCard({ actor, target, name, info, mods, o, res, shots, left, spent, catalog }) {
  const type = o.attackType === "full" ? "Full attack" : "Quick attack";
  const modeTag = mods.mode === "adv" ? " · advantage" : mods.mode === "dis" ? " · disadvantage" : "";
  const parts = mods.parts.map(p => `${esc(p.label)} ${fmt(p.value)}`).join(", ");
  let html = `<div class="ranger-attack-card npc-attack-card"><header><strong>${esc(actor.name)}: ${esc(info.name)}</strong><span>${type}${o.aim === "acc" ? ", aimed" : o.aim === "dmg" ? ", aimed (damage)" : ""} · vs ${esc(name)}</span></header>`;
  html += `<p class="tohit">1d20 ${fmt(mods.flat)} vs evasion ${mods.evasion}${modeTag}<br><small>${parts}</small></p>`;
  for (const n of mods.notes) html += `<p class="note">${esc(n)}</p>`;
  if (mods.autoMiss) html += `<p class="banner miss">Automatic miss: ${esc(mods.autoMiss)}.</p>`;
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
          dmg = damageNumber(s.damage.final, damageBreakdown(s.damage, { critBonus: s.critBonus, rending: info.rending, sources: info.damageSources }));
        }
        html += `<tr><td>${n}</td><td>${roll}</td><td>${badge}</td><td>${dmg}</td><td>${s.hit ? s.pen : "–"}</td></tr>`;
      });
    }
    html += `</tbody></table>`;
    const hits = res.slots.flatMap(s => s.shots).filter(s => s.hit).length;
    html += `<p class="sum">${hits} hit${hits === 1 ? "" : "s"}, <strong>${total}</strong> total damage.</p>`;
  }
  if (res.drift) html += `<p class="banner miss">Missed: it drifts ${res.drift.spaces} space${res.drift.spaces === 1 ? "" : "s"} ${res.drift.direction === 1 ? "past the target" : "short of the target"}, then explodes. Roll its damage by hand.</p>`;
  const tagsKey = Object.keys(info.stats ?? {}).find(k => /tags/i.test(k));
  const tagChips = String(info.stats?.[tagsKey] ?? "").split(/[,\n]/).map(t => t.trim()).filter(Boolean);
  html += hitEffectLines(tagChips.map(n => ({ name: n })), res);
  if (tagChips.length) html += `<div class="tags">${tagChips.map(t => `<span class="chip" data-tooltip="${esc(withValue(t, catalog?.tagEffect(t) ?? ""))}">${esc(t)}</span>`).join("")}</div>`;
  if (info.capMax != null && o.mode !== "melee") html += `<p class="ammo">Ammo: ${spent} spent, ${left} / ${info.capMax} left.</p>`;
  if (shots.length && target) html += applyButtonHtml(target, name);
  else if (shots.length) html += ASSIGN_BUTTON; // rolled with nobody picked: the GM can still point it at someone
  return html + `</div>`;
}

/**
 * The Assign target button on an attack that was rolled with nobody picked (GM only): choose who it hit, and the card gets
 * its Apply Damage button. The hits were rolled against Evasion 10, so a note says so when the new target's Evasion differs.
 */
export async function assignNpcTarget(message, button) {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can assign a target.");
  const hit = message.getFlag("ranger", "npcHit");
  if (!hit || hit.target) return;
  const attacker = game.actors.get(message.speaker?.actor) ?? { id: "", getActiveTokens: () => [] };
  const { scene, others } = targetChoices(attacker);
  const all = [...scene, ...others];
  if (!all.length) return ui.notifications.warn("There is nobody to assign it to.");
  const opt = c => `<option value="${esc(c.value)}">${esc(c.label)}${c.targeted ? " (targeted)" : ""}</option>`;
  const value = await foundry.applications.api.DialogV2.wait({
    window: { title: "Assign target" }, classes: ["ranger-roll"], position: { width: 380 }, rejectClose: false,
    content: `<div class="roll-form"><p>${esc(hit.attacker)}: ${esc(hit.attack)} was rolled with no target. Who did it hit?</p>
      <label>Target <select name="target">${scene.length ? `<optgroup label="In this scene">${[...scene].sort((a, b) => Number(b.targeted) - Number(a.targeted)).map(opt).join("")}</optgroup>` : ""}${others.length ? `<optgroup label="Not on this scene">${others.map(opt).join("")}</optgroup>` : ""}</select></label></div>`,
    buttons: [
      { action: "ok", label: "Assign", default: true, callback: (ev, btn) => btn.form.elements.target.value },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  const choice = all.find(c => c.value === value);
  if (!choice) return;
  const target = choice.actor, name = target.token?.name ?? choice.label.replace(/ \(.*\)$/, "");
  const evasion = evasionOf(target);
  const note = evasion !== 10 ? `<p class="note">Assigned afterwards: the hits were rolled against Evasion 10 and ${esc(name)}'s Evasion is ${evasion}, so check that they still land.</p>` : `<p class="note">Assigned afterwards (rolled against Evasion 10, same as ${esc(name)}).</p>`;
  const content = String(message.content).replace(/<button[^>]*data-ranger-assign[\s\S]*?<\/button>/, note + applyButtonHtml(target, name)).replace("vs no target", `vs ${esc(name)}`);
  await message.setFlag("ranger", "npcHit", { ...hit, target: target.uuid });
  await message.update({ content });
}

/** Has this roll's damage already been put on the sheet? (Looks for the result card it made.) */
export const wasApplied = message => !!(game.messages?.contents ?? []).some(m => (m.flags?.ranger?.damage?.from === message.id && !m.flags.ranger.damage.undone) || m.flags?.ranger?.vehicle?.from === message.id);

/** The Apply Damage button: deal the stored hits to the target's sheet as it is now, post the result with an Undo. */
export async function applyNpcHit(message, button) {
  const hit = message.getFlag("ranger", "npcHit");
  const target = hit?.target ? fromUuidSync(hit.target) : null;
  if (!target) return ui.notifications.warn("That character can't be found any more.");
  if (!game.user.isGM && !target.isOwner) return ui.notifications.warn("Only the GM or the owner of that sheet can apply this damage.");
  if (wasApplied(message)) { button.disabled = true; button.textContent = "Applied"; return; }
  button.disabled = true; // a double click can't apply twice
  if (target.type === "vehicle") { // a vehicle takes it on its armor chunks, with complications to roll
    await applyVehicleHits(target, target, hit.shots.map(s => ({ damage: s.damage, pen: s.pen })), { antiArmor: !!hit.weapon?.antiArmor, from: message.id, source: `${hit.attacker}: ${hit.attack}` });
    button.textContent = "Applied";
    return;
  }
  const current = targetFromActor(target);
  const result = resolveShots(current, hit.shots, hit.weapon);
  await target.update(damageUpdate(current, result.creature), { rangerLog: { kind: "in", source: `${hit.attacker}: ${hit.attack}` } });
  logOutgoing(hit.attackerId, { target: target.name, source: hit.attack, totals: result.totals });
  const poncho = await spendBlastPoncho(target, result);
  const c = result.creature, maxHP = current.hp.max;
  const before = { hp: current.hp.value, armor: current.armor.value, shield: current.shield.value, shieldAb: current.shield.ablative.value, ablative: current.armor.ablative.value };
  const after = { hp: c.hp.value, armor: c.armor.value, shield: c.shield.value, shieldAb: c.shield.ablative.value, ablative: c.armor.ablative.value };
  const rows = result.hits.map(h => `<tr><td>${h.n}</td><td>${damageNumber(h.damage, h.steps)}</td><td>${h.shield ? `−${h.shield}` : h.shieldAblative ? `−${h.shieldAblative} ablative` : "–"}</td><td>${h.armor ? `−${h.armor}` : h.ablative ? `−${h.ablative} ablative` : "–"}</td><td>${h.hp ? `<strong>−${h.hp}</strong>` : "–"}</td></tr>`).join("");
  const flags = [];
  if (poncho) flags.push(BLAST_PONCHO_NOTE(poncho.name));
  if (result.staggered) flags.push("Staggered: took HP damage, can't Advance on its next turn.");
  if (result.lostHalfAction) flags.push("Penetration: loses a half action (doesn't stack).");
  if (c.hp.value <= -maxHP) flags.push(`HP is ${c.hp.value}, at or below −${maxHP}: it can't Endure.`);
  else if (c.hp.value <= 0) flags.push(`HP is ${c.hp.value}: down, unless it can Endure or has a special ability.`);
  await ChatMessage.create({
    content: `<div class="ranger-resolve-card take-damage"><header><strong>${esc(target.name)} takes damage</strong><span>${esc(hit.attacker)}: ${esc(hit.attack)}</span></header>
      <table><thead><tr><th>Hit</th><th>Dmg</th><th>Shield</th><th>Armor</th><th>HP</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="now">Now: Shield ${pool(c.shield.value, c.shield.max)}${c.shield.ablative.max > 0 ? ` (ablative ${pool(c.shield.ablative.value, c.shield.ablative.max)})` : ""}${c.armor.ablative.max > 0 ? ` · Ablative ${pool(c.armor.ablative.value, c.armor.ablative.max)}` : ""} · Armor ${pool(c.armor.value, c.armor.max)} · HP ${pool(c.hp.value, maxHP)}</p>
      ${flags.map(f => `<p class="flag">${esc(f)}</p>`).join("")}<button type="button" data-ranger-undo>Undo</button></div>`,
    flags: { ranger: { damage: { actor: target.id, uuid: target.uuid, before, after, undone: false, from: message.id } } }
  });
  button.textContent = "Applied";
}
