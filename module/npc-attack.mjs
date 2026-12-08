import { resolveAttack } from "./attack.mjs";
import { resolveShots } from "./damage.mjs";
import { damageRoller, hitEffectLines } from "./attack-roll.mjs";
import { targetFromActor } from "./take-damage.mjs";
import { activeLoadout, attackInfo, hasAmmo, itemAttackInfo, npcMods } from "./npc.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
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
  const others = [...(game.actors?.contents ?? game.actors ?? [])].filter(a => a.id !== actor.id && !shown.has(a.id) && ["ranger", "npc"].includes(a.type));
  const kind = a => (a.type === "ranger" ? "Ranger" : "Enemy");
  return {
    scene: tokens.map(t => ({ value: `t:${t.id}`, label: t.name, targeted: !!game.user.targets?.has?.(t), actor: t.actor })),
    others: others.map(a => ({ value: `a:${a.id}`, label: `${a.name} (${kind(a)}, no token here)`, targeted: false, actor: a })).sort((x, y) => x.label.localeCompare(y.label))
  };
}

/** A choice value ("t:<token id>" or "a:<actor id>") back to the actor it points at. */
const actorForChoice = v => (v.startsWith("t:") ? canvas.tokens.get(v.slice(2))?.actor : game.actors.get(v.slice(2))) ?? null;

/**
 * Ask who is being attacked (the GM's targeted tokens come pre-filled, each can be swapped or removed, more can be added),
 * and show the attack's numbers like a weapon attack does. Resolves to { targets: [{ actor, name }], bonus, mode, pulls, free } or null.
 */
async function promptNpcAttack(actor, info, row, catalog) {
  const { DialogV2 } = foundry.applications.api;
  const { scene, others } = targetChoices(actor);
  const targeted = scene.filter(c => c.targeted);
  const opt = (c, sel) => `<option value="${esc(c.value)}" data-evasion="${evasionOf(c.actor)}" ${sel ? "selected" : ""}>${esc(c.label)}${c.targeted ? " (targeted)" : ""}</option>`;
  const options = sel => `<option value="" data-evasion="">— no target —</option>`
    + (scene.length ? `<optgroup label="In this scene">${[...scene].sort((a, b) => Number(b.targeted) - Number(a.targeted)).map(c => opt(c, sel?.value === c.value)).join("")}</optgroup>` : "")
    + (others.length ? `<optgroup label="Not on this scene">${others.map(c => opt(c, sel?.value === c.value)).join("")}</optgroup>` : "");
  const row1 = sel => `<div class="trow"><select name="target">${options(sel)}</select><button type="button" class="icon" data-remove aria-label="Remove target">✕</button></div>`;
  const stat = [["Hit", fmt(info.hit)], ["Damage", info.damage], ["Pen", info.pen], ["Crit", info.critX < 20 ? `${info.critX}+` : "20"], ["Auto", info.auto], ["Recoil", info.recoil], ["Range", info.range || "–"]]
    .map(([k, v]) => `<span><em>${k}</em> ${esc(v)}</span>`).join("");
  const tags = String(row.tags ?? "").split(/[,\n]/).map(t => t.trim()).filter(Boolean)
    .map(t => `<span class="chip" data-tooltip="${esc(withValue(t, catalog?.tagEffect(t) ?? ""))}">${esc(t)}</span>`).join("");
  const ammoLine = info.ammoMax > 0 ? `<span><em>Ammo</em> ${info.ammo} / ${info.ammoMax}</span>` : "";
  const content = `<div class="roll-form npc-attack ranger-attack">
    <h3 class="weapon-title">${esc(info.name)}</h3>
    <div class="wstats">${stat}${ammoLine}</div>
    ${tags ? `<div class="tagrow">${tags}</div>` : ""}
    ${row.note ? `<p class="hint">${esc(row.note)}</p>` : ""}
    <p class="hint">${targeted.length ? "Your targeted tokens are filled in. Change a target with its dropdown, or add or remove others." : "No token is targeted. Pick who is being attacked."}${info.ammoMax > 0 ? " Each target is a separate attack and spends ammo." : ""}</p>
    <div class="targets">${(targeted.length ? targeted : [null]).map(row1).join("")}</div>
    <button type="button" data-add>+ Add target</button>
    <div class="cols">
      <label>Attack modifier <input type="number" name="bonus" value="0" step="1"></label>
      <label>Roll <select name="mode"><option value="normal">Normal</option><option value="adv">Advantage</option><option value="dis">Disadvantage</option></select></label>
      ${info.auto > 1 ? `<label>Pulls (Auto ${info.auto}) <input type="number" name="pulls" value="1" min="1" max="${info.auto}" step="1"></label>` : ""}
    </div>
    <label class="check"><input type="checkbox" name="free"> <span>Don't spend ammo</span></label>
    <p class="tohit" data-role="tohit"></p>
  </div>`;
  const tpl = row1(null);
  return DialogV2.wait({
    window: { title: `${info.name}: who is it attacking?` }, classes: ["ranger-roll"], position: { width: 460 }, rejectClose: false,
    content,
    render: (event, dialog) => {
      const el = dialog.element, form = el.querySelector("form") ?? el;
      const box = el.querySelector(".targets");
      // the live line: the attack's total bonus and what each chosen target's Evasion is
      const sync = () => {
        const bonus = Number(form.querySelector("[name=bonus]").value) || 0, mode = form.querySelector("[name=mode]").value;
        const evs = [...el.querySelectorAll("select[name=target]")].map(s => s.selectedOptions[0]).filter(o => o?.value).map(o => `${o.textContent.replace(/ \(.*\)$/, "")} ${o.dataset.evasion}`);
        el.querySelector("[data-role=tohit]").innerHTML = `1d20 ${fmt(info.hit + bonus)}${mode === "adv" ? " · advantage" : mode === "dis" ? " · disadvantage" : ""}${evs.length ? ` vs Evasion: ${esc(evs.join(", "))}` : ""}`;
      };
      el.querySelector("[data-add]").addEventListener("click", () => { box.insertAdjacentHTML("beforeend", tpl); sync(); });
      el.addEventListener("click", ev => { const b = ev.target.closest("[data-remove]"); if (b) { b.closest(".trow").remove(); sync(); } });
      el.addEventListener("change", sync); el.addEventListener("input", sync);
      sync();
    },
    buttons: [
      {
        action: "go", label: "Attack", default: true,
        callback: (ev, b) => {
          const f = b.form.elements;
          const values = [...new Set([...b.form.querySelectorAll("select[name=target]")].map(s => s.value).filter(Boolean))];
          const targets = values.map(v => actorForChoice(v)).filter(Boolean).map(a => ({ actor: a, name: a.token?.name ?? a.name }));
          return { targets, bonus: Number(f.bonus.value) || 0, mode: f.mode.value, pulls: f.pulls ? Number(f.pulls.value) || 1 : 1, free: f.free.checked };
        }
      },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
}

/** What changes on a target's sheet when `c` (the engine's result) replaces `current`. */
export function damageUpdate(current, c) {
  return {
    "system.health.hp.value": c.hp.value, "system.health.armorHp.value": c.armor.value, "system.health.shieldHp.value": c.shield.value,
    ...(current.armor.ablative.max > 0 ? { "system.health.ablative.value": c.armor.ablative.value } : {})
  };
}

/** Make one of an NPC's attacks against the targets the GM confirms. Damage is applied afterwards with the card's Apply Damage button. */
export async function npcAttack(actor, attackId) {
  const loadout = activeLoadout(actor.system);
  // an attack is either one typed into the loadout, or a weapon item the NPC carries (catalog stats, attachments and loaded ammo)
  const item = actor.items?.get(attackId);
  let row = loadout?.attacks?.find(a => a.id === attackId), info;
  if (item?.type === "weapon") {
    const w = weaponInfo(item);
    info = itemAttackInfo(w, item.system.npcHit);
    row = { tags: w.stats?.[Object.keys(w.stats ?? {}).find(k => /tags/i.test(k))] ?? "", note: "" };
  } else if (row) info = attackInfo(row);
  if (!info) return ui.notifications.warn("That attack can't be found.");
  if (!info.damage) return ui.notifications.warn(`${info.name} has no damage. Add a damage roll such as 1d8 + 2.`);
  const catalog = await getCatalog();
  const o = await promptNpcAttack(actor, info, row, catalog);
  if (!o) return;
  if (!o.targets.length) return ui.notifications.warn("Pick at least one target.");

  let ammo = info.ammo;
  const rolls = [];
  for (const { actor: target, name } of o.targets) {
    const mods = npcMods(info, o, evasionOf(target));
    const spent = o.free ? 0 : mods.ammoSpent;
    if (!hasAmmo({ ...info, ammo }, spent)) { ui.notifications.warn(`${info.name} is out of ammo (${ammo} left, needs ${spent}).`); break; }
    const evaluate = async f => { const r = await new Roll(f).evaluate(); rolls.push(r); return r; };
    const res = await resolveAttack({
      info: { ...info, unreliable: 0 }, mods, o: { mode: info.melee ? "melee" : "ranged", attackType: "full", critChoice: "double" },
      rollNat: async mode => (await evaluate(mode === "adv" ? "2d20kh" : mode === "dis" ? "2d20kl" : "1d20")).dice[0].total,
      rollDamage: damageRoller(evaluate), rollDrift: async () => ({ direction: 1, spaces: 0 })
    });
    ammo -= spent;

    // every pull that hit, in order. They are dealt when someone presses Apply Damage.
    const shots = [];
    for (const slot of res.slots) for (const s of slot.shots) if (s.hit && s.damage) shots.push({ n: shots.length + 1, damage: s.damage.final, pen: s.pen, ignoreArmor: false });
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor, token: actor.token }),
      content: attackCard({ actor, name, row, info, mods, res, shots }),
      rolls: [...rolls.splice(0)],
      flags: { ranger: shots.length ? { npcHit: { target: target.uuid, attacker: actor.name, attack: info.name, shots, weapon: info.flags } } : {} }
    });
  }

  if (!o.free && info.ammoMax > 0 && ammo !== info.ammo && item?.type === "weapon") {
    await item.update({ "system.rounds": Math.max(0, ammo) });
  } else if (!o.free && info.ammoMax > 0 && ammo !== info.ammo) {
    const loadouts = foundry.utils.deepClone(actor.system.loadouts);
    const l = loadouts.find(x => x.id === loadout.id);
    l.attacks.find(a => a.id === attackId).ammo = Math.max(0, ammo);
    await actor.update({ "system.loadouts": loadouts });
  }
}

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

/** The roll: what was rolled, what hit, and the damage dealt per hit. Damage reaches the target when Apply Damage is pressed. */
function attackCard({ actor, name, row, info, mods, res, shots }) {
  const modeTag = mods.mode === "adv" ? " · advantage" : mods.mode === "dis" ? " · disadvantage" : "";
  let html = `<div class="ranger-resolve-card npc-attack-card"><header><strong>${esc(actor.name)}: ${esc(info.name)}</strong><span>vs ${esc(name)}</span></header>`;
  html += `<p class="tohit">1d20 ${fmt(mods.flat)} vs evasion ${mods.evasion}${modeTag}</p>`;
  for (const slot of res.slots) {
    html += `<p class="note">${slot.shots.map(s => `Natural ${slot.nat} → ${s.total}: <strong>${s.hit ? (slot.crit ? "CRITICAL HIT" : "Hit") : "Miss"}</strong>`).join(" · ")}</p>`;
  }
  if (!shots.length) return html + `<p class="flag">No hit, so no damage.</p></div>`;
  const tagChips = String(row.tags ?? "").split(/[,\n]/).map(t => t.trim()).filter(Boolean).map(n => ({ name: n }));
  html += `<p class="dealt">Damage: ${shots.map(s => `<strong>${s.damage}</strong>`).join(" + ")}${shots[0].pen ? `, Pen ${shots[0].pen}` : ""}</p>`;
  html += hitEffectLines(tagChips, res);
  html += `<button type="button" data-ranger-apply data-tooltip="Puts this damage on ${esc(name)}'s sheet (Shield, then Armor, then HP). The GM or the sheet's owner can press it.">Apply Damage to ${esc(name)}</button></div>`;
  return html;
}

/** Has this roll's damage already been put on the sheet? (Looks for the result card it made.) */
export const wasApplied = message => !!(game.messages?.contents ?? []).some(m => m.flags?.ranger?.damage?.from === message.id && !m.flags.ranger.damage.undone);

/** The Apply Damage button: deal the stored hits to the target's sheet as it is now, post the result with an Undo. */
export async function applyNpcHit(message, button) {
  const hit = message.getFlag("ranger", "npcHit");
  const target = hit && fromUuidSync(hit.target);
  if (!target) return ui.notifications.warn("That character can't be found any more.");
  if (!game.user.isGM && !target.isOwner) return ui.notifications.warn("Only the GM or the owner of that sheet can apply this damage.");
  if (wasApplied(message)) { button.disabled = true; button.textContent = "Applied"; return; }
  button.disabled = true; // a double click can't apply twice
  const current = targetFromActor(target);
  const result = resolveShots(current, hit.shots, hit.weapon);
  await target.update(damageUpdate(current, result.creature));
  const c = result.creature, maxHP = current.hp.max;
  const before = { hp: current.hp.value, armor: current.armor.value, shield: current.shield.value, ablative: current.armor.ablative.value };
  const after = { hp: c.hp.value, armor: c.armor.value, shield: c.shield.value, ablative: c.armor.ablative.value };
  const rows = result.hits.map(h => `
    <tr><td>${h.n}</td><td>${h.damage}</td><td>${h.shield ? `−${h.shield}` : "–"}</td><td>${h.armor ? `−${h.armor}` : h.ablative ? `−${h.ablative} ablative` : "–"}</td><td>${h.hp ? `<strong>−${h.hp}</strong>` : "–"}</td></tr>
    <tr class="why"><td></td><td colspan="4">${h.steps.map(esc).join(" ")}</td></tr>`).join("");
  const flags = [];
  if (result.staggered) flags.push("Staggered: took HP damage, can't Advance on its next turn.");
  if (result.lostHalfAction) flags.push("Penetration: loses a half action (doesn't stack).");
  if (c.hp.value <= -maxHP) flags.push(`HP is ${c.hp.value}, at or below −${maxHP}: it can't Endure.`);
  else if (c.hp.value <= 0) flags.push(`HP is ${c.hp.value}: down, unless it can Endure or has a special ability.`);
  await ChatMessage.create({
    content: `<div class="ranger-resolve-card take-damage"><header><strong>${esc(target.name)} takes damage</strong><span>${esc(hit.attacker)}: ${esc(hit.attack)}</span></header>
      <table><thead><tr><th>Hit</th><th>Dmg</th><th>Shield</th><th>Armor</th><th>HP</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="now">Now: Shield ${pool(c.shield.value, c.shield.max)}${c.armor.ablative.max > 0 ? ` · Ablative ${pool(c.armor.ablative.value, c.armor.ablative.max)}` : ""} · Armor ${pool(c.armor.value, c.armor.max)} · HP ${pool(c.hp.value, maxHP)}</p>
      ${flags.map(f => `<p class="flag">${esc(f)}</p>`).join("")}<button type="button" data-ranger-undo>Undo</button></div>`,
    flags: { ranger: { damage: { actor: target.id, uuid: target.uuid, before, after, undone: false, from: message.id } } }
  });
  button.textContent = "Applied";
}
