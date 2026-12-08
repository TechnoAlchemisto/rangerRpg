import { resolveAttack } from "./attack.mjs";
import { resolveShots } from "./damage.mjs";
import { damageRoller, hitEffectLines } from "./attack-roll.mjs";
import { targetFromActor } from "./take-damage.mjs";
import { activeLoadout, attackInfo, hasAmmo, npcMods } from "./npc.mjs";
import { esc, fmt } from "./util.mjs";

const evasionOf = actor => actor.system.derived?.evasion ?? actor.system.evasion ?? 10;

/** Tokens on this scene that could be hit: everything except the attacker's own tokens. */
function candidates(actor) {
  const own = new Set(actor.getActiveTokens?.().map(t => t.id) ?? []);
  return (canvas.tokens?.placeables ?? []).filter(t => t.actor && !own.has(t.id));
}

/**
 * Ask who is being attacked (the GM's targeted tokens come pre-filled, each can be swapped or removed, more can be added)
 * and the roll options. Resolves to { tokens, bonus, mode, pulls, free } or null.
 */
async function promptNpcAttack(actor, info) {
  const { DialogV2 } = foundry.applications.api;
  const all = candidates(actor);
  const targeted = [...(game.user.targets ?? [])].filter(t => all.some(a => a.id === t.id));
  const option = (t, sel) => `<option value="${t.id}" ${sel ? "selected" : ""}>${esc(t.name)}${game.user.targets?.has(t) ? " (targeted)" : ""}</option>`;
  const row = sel => `<div class="trow"><select name="target"><option value="">— no target —</option>${all.map(t => option(t, sel?.id === t.id)).join("")}</select><button type="button" class="icon" data-remove aria-label="Remove target">✕</button></div>`;
  const rows = (targeted.length ? targeted : [null]).map(row).join("");
  const ammoLine = info.ammoMax > 0 ? `<p class="hint">Ammo: ${info.ammo} / ${info.ammoMax}. Each target is a separate attack and spends ammo.</p>` : "";
  const content = `<div class="roll-form npc-attack">
    <p class="hint">${targeted.length ? "These are your targeted tokens. Change a target with its dropdown, add or remove others." : "No token is targeted. Pick who is being attacked."}</p>
    <div class="targets">${rows}</div>
    <button type="button" data-add>+ Add target</button>
    <div class="cols">
      <label>Attack modifier <input type="number" name="bonus" value="0" step="1"></label>
      <label>Roll <select name="mode"><option value="normal">Normal</option><option value="adv">Advantage</option><option value="dis">Disadvantage</option></select></label>
      ${info.auto > 1 ? `<label>Pulls (Auto ${info.auto}) <input type="number" name="pulls" value="1" min="1" max="${info.auto}" step="1"></label>` : ""}
    </div>
    <label class="check"><input type="checkbox" name="free"> <span>Don't spend ammo</span></label>
    ${ammoLine}
  </div>`;
  const tpl = row(null);
  return DialogV2.wait({
    window: { title: `${info.name}: who is it attacking?` }, classes: ["ranger-roll"], position: { width: 420 }, rejectClose: false,
    content,
    render: (event, dialog) => {
      const el = dialog.element;
      const box = el.querySelector(".targets");
      el.querySelector("[data-add]").addEventListener("click", () => box.insertAdjacentHTML("beforeend", tpl));
      el.addEventListener("click", ev => { const b = ev.target.closest("[data-remove]"); if (b) b.closest(".trow").remove(); });
    },
    buttons: [
      {
        action: "go", label: "Attack", default: true,
        callback: (ev, b) => {
          const f = b.form.elements;
          const ids = [...new Set([...b.form.querySelectorAll("select[name=target]")].map(s => s.value).filter(Boolean))];
          return { tokens: ids.map(id => canvas.tokens.get(id)).filter(Boolean), bonus: Number(f.bonus.value) || 0, mode: f.mode.value, pulls: f.pulls ? Number(f.pulls.value) || 1 : 1, free: f.free.checked };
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

/** Make one of an NPC's attacks against the targets the GM confirms, and apply the damage. */
export async function npcAttack(actor, attackId) {
  const loadout = activeLoadout(actor.system);
  const row = loadout?.attacks?.find(a => a.id === attackId);
  if (!row) return ui.notifications.warn("That attack can't be found.");
  const info = attackInfo(row);
  if (!info.damage) return ui.notifications.warn(`${info.name} has no damage. Add a damage roll such as 1d8 + 2.`);
  const o = await promptNpcAttack(actor, info);
  if (!o) return;
  if (!o.tokens.length) return ui.notifications.warn("Pick at least one target.");

  let ammo = info.ammo;
  const rolls = [];
  for (const token of o.tokens) {
    const target = token.actor;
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

    // every pull that hit, in order, dealt to this target
    const shots = [];
    for (const slot of res.slots) for (const s of slot.shots) if (s.hit && s.damage) shots.push({ n: shots.length + 1, damage: s.damage.final, pen: s.pen, ignoreArmor: false });
    const current = targetFromActor(target);
    const result = shots.length ? resolveShots(current, shots, info.flags) : null;
    if (result) await target.update(damageUpdate(current, result.creature));
    const before = { hp: current.hp.value, armor: current.armor.value, shield: current.shield.value, ablative: current.armor.ablative.value };
    const after = result ? { hp: result.creature.hp.value, armor: result.creature.armor.value, shield: result.creature.shield.value, ablative: result.creature.armor.ablative.value } : before;
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor, token: actor.token }),
      content: attackCard({ actor, target, row, info, mods, res, result, current, o }),
      rolls: [...rolls.splice(0)],
      flags: { ranger: result ? { damage: { actor: target.id, uuid: target.uuid, before, after, undone: false } } : {} }
    });
  }

  if (!o.free && info.ammoMax > 0 && ammo !== info.ammo) {
    const loadouts = foundry.utils.deepClone(actor.system.loadouts);
    const l = loadouts.find(x => x.id === loadout.id);
    l.attacks.find(a => a.id === attackId).ammo = Math.max(0, ammo);
    await actor.update({ "system.loadouts": loadouts });
  }
}

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

function attackCard({ actor, target, row, info, mods, res, result, current, o }) {
  const modeTag = mods.mode === "adv" ? " · advantage" : mods.mode === "dis" ? " · disadvantage" : "";
  let html = `<div class="ranger-resolve-card take-damage npc-attack-card"><header><strong>${esc(actor.name)}: ${esc(info.name)}</strong><span>vs ${esc(target.name)}</span></header>`;
  html += `<p class="tohit">1d20 ${fmt(mods.flat)} vs evasion ${mods.evasion}${modeTag}</p>`;
  for (const slot of res.slots) {
    html += `<p class="note">${slot.shots.map(s => `Natural ${slot.nat} → ${s.total}: <strong>${s.hit ? (slot.crit ? "CRITICAL HIT" : "Hit") : "Miss"}</strong>`).join(" · ")}</p>`;
  }
  if (!result) {
    html += `<p class="flag">No hit, so no damage.</p></div>`;
    return html;
  }
  const rows = result.hits.map(h => `
    <tr><td>${h.n}</td><td>${h.damage}</td><td>${h.shield ? `−${h.shield}` : "–"}</td><td>${h.armor ? `−${h.armor}` : h.ablative ? `−${h.ablative} ablative` : "–"}</td><td>${h.hp ? `<strong>−${h.hp}</strong>` : "–"}</td></tr>
    <tr class="why"><td></td><td colspan="4">${h.steps.map(esc).join(" ")}</td></tr>`).join("");
  const c = result.creature, maxHP = current.hp.max;
  html += `<table><thead><tr><th>Hit</th><th>Dmg</th><th>Shield</th><th>Armor</th><th>HP</th></tr></thead><tbody>${rows}</tbody></table>`;
  html += `<p class="now">${esc(target.name)} now: Shield ${pool(c.shield.value, c.shield.max)} · Armor ${pool(c.armor.value, c.armor.max)}${c.armor.ablative.max > 0 ? ` · Ablative ${pool(c.armor.ablative.value, c.armor.ablative.max)}` : ""} · HP ${pool(c.hp.value, maxHP)}</p>`;
  const flags = [];
  if (result.staggered) flags.push("Staggered: took HP damage, can't Advance on its next turn.");
  if (result.lostHalfAction) flags.push("Penetration: loses a half action (doesn't stack).");
  if (c.hp.value <= -maxHP) flags.push(`HP is ${c.hp.value}, at or below −${maxHP}: it can't Endure.`);
  else if (c.hp.value <= 0) flags.push(`HP is ${c.hp.value}: down, unless it can Endure or has a special ability.`);
  html += flags.map(f => `<p class="flag">${esc(f)}</p>`).join("");
  const tagChips = String(row.tags ?? "").split(/[,\n]/).map(t => t.trim()).filter(Boolean).map(name => ({ name }));
  html += hitEffectLines(tagChips, res);
  html += `<button type="button" data-ranger-undo>Undo</button></div>`;
  return html;
}
