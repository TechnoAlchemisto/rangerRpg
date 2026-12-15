import { resolveShots, damageUpdate } from "./damage.mjs";
import { promptTakeDamage } from "./apps/damage-dialog.mjs";
import { esc } from "./util.mjs";
import { damageNumber } from "./breakdown.mjs";
import { activeBlastPoncho, spendBlastPoncho, BLAST_PONCHO_NOTE } from "./poncho.mjs";

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

/** What the actor's sheet looks like as a damage target. */
export function targetFromActor(actor) {
  const h = actor.system.health, d = actor.system.derived ?? {};
  return {
    name: actor.name,
    shield: { value: h.shieldHp.value, max: h.shieldHp.max, mitigation: h.shieldHp.mitigation ?? 0, ablative: { value: h.shieldAblative?.value ?? 0, max: h.shieldAblative?.max ?? 0 } },
    armor: { value: h.armorHp.value, max: h.armorHp.max, rating: h.armorRating, resist: h.resist, deflect: h.deflect ?? 0, suit: !!actor.system.suit, blastPoncho: !!activeBlastPoncho(actor.items ?? []), ablative: { value: h.ablative?.value ?? 0, max: h.ablative?.max ?? 0 } },
    hp: { value: h.hp.value, max: d.maxHP ?? h.hp.max ?? h.hp.value, resist: h.hpResist ?? 0 }
  };
}

/** The answers from the Take Damage prompt -> the hits and weapon flags the damage engine wants. Pure. */
export function planDamage(o) {
  const hits = Math.max(1, Math.trunc(Number(o.hits)) || 1);
  let damage = Math.max(0, Math.trunc(Number(o.damage)) || 0);
  const halved = !!(o.explosive && o.agilityPassed);
  if (halved) damage = Math.floor(damage / 2);
  const pen = Math.max(0, Math.trunc(Number(o.pen)) || 0);
  const shots = Array.from({ length: hits }, (_, i) => ({ n: i + 1, damage, pen, ignoreArmor: false }));
  const weapon = {
    melee: !!o.melee, antiPersonnel: !!o.antiPersonnel, antiArmor: !!o.antiArmor, disrupting: !!o.disrupting,
    rupture: Math.max(0, Math.trunc(Number(o.rupture)) || 0), flame: !!o.flame, explosive: !!o.explosive
  };
  return { shots, weapon, halved, damage };
}

/** Run a prompt's answers against the actor's current pools without changing anything. */
export function previewDamage(actor, o) {
  const { shots, weapon, halved } = planDamage(o);
  return { ...resolveShots(targetFromActor(actor), shots, weapon), halved };
}

const TAGS = o => [
  o.antiPersonnel && "Anti-Personnel", o.antiArmor && "Anti-Armor", o.disrupting && "Disrupting", o.rupture > 0 && `Rupture ${o.rupture}`,
  o.flame && "Flame", o.explosive && "Explosive", o.melee && "Melee"
].filter(Boolean);

/** Ask what hit the character, apply it to the sheet, and post what happened. */
export async function takeDamage(actor) {
  const current = targetFromActor(actor);
  const o = await promptTakeDamage({ name: actor.name, current, preview: o => previewDamage(actor, o) });
  if (!o) return;
  if (!(Number(o.damage) > 0)) return ui.notifications.warn("Enter how much damage each hit does.");

  const { shots, weapon, halved, damage } = planDamage(o);
  const result = resolveShots(current, shots, weapon);
  const c = result.creature;
  const before = { hp: current.hp.value, armor: current.armor.value, shield: current.shield.value, shieldAb: current.shield.ablative.value, ablative: current.armor.ablative.value };
  const after = { hp: c.hp.value, armor: c.armor.value, shield: c.shield.value, shieldAb: c.shield.ablative.value, ablative: c.armor.ablative.value };
  await actor.update(damageUpdate(current, c), { rangerLog: { kind: "in", source: "Damage taken" } });

  const poncho = await spendBlastPoncho(actor, result);
  if (poncho) result.ponchoNote = BLAST_PONCHO_NOTE(poncho.name);
  const luck = actor.system.luck ?? 0, maxHP = current.hp.max;
  const owners = game.users.filter(u => u.isGM || actor.testUserPermission?.(u, "OWNER")).map(u => u.id);
  await ChatMessage.create({
    whisper: owners, speaker: ChatMessage.getSpeaker({ actor }),
    content: damageCard({ actor, o, result, halved, damage, tags: TAGS({ ...o, rupture: weapon.rupture }), before, after, maxHP, luck }),
    flags: { ranger: { damage: { actor: actor.id, uuid: actor.uuid, before, after, undone: false } } }
  });
}

function damageCard({ actor, o, result, halved, damage, tags, before, after, maxHP, luck }) {
  const c = result.creature, hits = result.hits.length;
  const rows = result.hits.map(h => `
    <tr><td>${h.n}</td><td>${damageNumber(h.damage, h.steps)}</td><td>${h.shield ? `−${h.shield}` : h.shieldAblative ? `−${h.shieldAblative} ablative` : "–"}</td><td>${h.armor ? `−${h.armor}` : h.ablative ? `−${h.ablative} ablative` : "–"}</td><td>${h.hp ? `<strong>−${h.hp}</strong>` : "–"}</td></tr>`).join("");
  const flags = [], npc = actor.type === "npc";
  if (result.ponchoNote) flags.push(result.ponchoNote);
  if (halved) flags.push(`Agility check passed: half damage (${o.damage} → ${damage}, rounded down).`);
  if (npc) {
    if (result.staggered) flags.push("Staggered: took HP damage, can't Advance on its next turn.");
    if (result.lostHalfAction) flags.push("Penetration: loses a half action (doesn't stack).");
    if (c.hp.value <= -maxHP) flags.push(`HP is ${c.hp.value}, at or below −${maxHP}: it can't Endure.`);
    else if (c.hp.value <= 0) flags.push(`HP is ${c.hp.value}: down, unless it can Endure or has a special ability.`);
    if (result.totals.hp >= maxHP * 2) flags.push(`That's ${result.totals.hp} HP damage, twice its max HP: it dies instantly if it has no Luck left (it has ${luck}).`);
  } else {
  if (result.staggered) flags.push("Staggered: you took HP damage, so you can't Advance on your next turn.");
  if (result.lostHalfAction) flags.push("Penetration: you lose a half action (doesn't stack).");
  if (c.hp.value <= -maxHP) flags.push(`HP is ${c.hp.value}, at or below −${maxHP}: you can't Endure, so you go into Critical Condition at the start of your turn.`);
  else if (c.hp.value <= 0) flags.push(`HP is ${c.hp.value}: at the start of your turn you go into Critical Condition unless you Endure (take a Wound, heal ${Math.ceil(maxHP / 2)}). No reactions until you do.`);
  if (result.totals.hp >= maxHP * 2) flags.push(`That's ${result.totals.hp} HP damage, twice your max HP: you die instantly if you have no Luck left (you have ${luck}).`);
  }
  return `
  <div class="ranger-resolve-card take-damage">
    <header><strong>${esc(actor.name)} takes damage</strong><span>${hits} hit${hits === 1 ? "" : "s"} of ${damage}, Pen ${Math.max(0, Math.trunc(Number(o.pen)) || 0)}${tags.length ? `, ${tags.map(esc).join(", ")}` : ""}</span></header>
    <table><thead><tr><th>Hit</th><th>Dmg</th><th>Shield</th><th>Armor</th><th>HP</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="now">Now: Shield ${pool(c.shield.value, c.shield.max)}${c.shield.ablative.max > 0 ? ` (ablative ${pool(c.shield.ablative.value, c.shield.ablative.max)})` : ""}${c.armor.ablative.max > 0 ? ` · Ablative ${pool(c.armor.ablative.value, c.armor.ablative.max)}` : ""} · Armor ${pool(c.armor.value, c.armor.max)} · HP ${pool(c.hp.value, maxHP)}</p>
    ${flags.map(f => `<p class="flag">${esc(f)}</p>`).join("")}
    <button type="button" data-ranger-undo>Undo</button>
  </div>`;
}

/** Put the sheet back the way it was before a damage card, if nothing has changed it since. */
export async function undoDamage(message, button) {
  const d = message.getFlag("ranger", "damage");
  const actor = d && (d.uuid ? fromUuidSync(d.uuid) : game.actors.get(d.actor)); // a token's own copy of an NPC has a uuid
  if (!actor) return ui.notifications.warn("That character can't be found any more.");
  if (!game.user.isGM && !actor.isOwner) return;
  if (d.undone) return;
  const h = actor.system.health;
  if (h.hp.value !== d.after.hp || h.armorHp.value !== d.after.armor || h.shieldHp.value !== d.after.shield || (h.shieldAblative?.value ?? 0) !== (d.after.shieldAb ?? h.shieldAblative?.value ?? 0) || (h.ablative?.value ?? 0) !== (d.after.ablative ?? h.ablative?.value ?? 0)) {
    return ui.notifications.warn(`${actor.name}'s health has changed since this damage, so it can't be undone automatically. Edit the numbers on the sheet instead.`);
  }
  await actor.update({ "system.health.hp.value": d.before.hp, "system.health.armorHp.value": d.before.armor, "system.health.shieldHp.value": d.before.shield, ...(d.before.shieldAb != null && h.shieldAblative?.max > 0 ? { "system.health.shieldAblative.value": d.before.shieldAb } : {}), ...(d.before.ablative != null && h.ablative?.max > 0 ? { "system.health.ablative.value": d.before.ablative } : {}) }, { rangerLog: { kind: "undo", source: "Undo" } });
  await message.setFlag("ranger", "damage", { ...d, undone: true });
  if (button) { button.disabled = true; button.textContent = "Undone"; }
}
