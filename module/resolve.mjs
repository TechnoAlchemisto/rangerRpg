import { promptResolve } from "./apps/resolve-dialog.mjs";
import { activeCreatures, allCreatures, creatureFromFields, markDefeated, nextName, removeCreature, saveCreature } from "./creatures.mjs";
import { resolveShots } from "./damage.mjs";
import { esc } from "./util.mjs";
import { damageNumber } from "./breakdown.mjs";
import { targetFromActor } from "./take-damage.mjs";
import { damageUpdate } from "./npc-attack.mjs";
import { logOutgoing } from "./damage-log.mjs";
import { applyVehicleHits } from "./vehicle-actions.mjs";

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

/** Resolve a posted attack against a creature. GM only; the report is whispered to GMs. */
export async function resolveFromMessage(message) {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can resolve attacks.");
  const data = message.getFlag("ranger", "attack");
  const hits = (data?.shots ?? []).filter(s => s.hit && s.damage != null && !s.rerolled);
  if (!hits.length) return ui.notifications.info("That attack has no hits to resolve.");

  const applied = message.getFlag("ranger", "applied") ?? {};
  const creatures = activeCreatures();
  const r = await promptResolve({
    title: `Resolve attack: ${data.weapon.name}`, weaponName: data.weapon.name,
    hits: hits.map(h => ({ n: h.n, damage: h.damage, pen: h.pen, appliedTo: applied[h.n] ?? null })),
    creatures, defaultName: nextName(), onDefeat: defeat, npcs: sceneEnemies(), otherNpcs: otherEnemies()
  });
  if (!r) return;
  const chosen = hits.filter(h => r.shots.includes(h.n));
  if (!chosen.length) return ui.notifications.warn("No shots were selected.");
  if (r.npcUuid) return resolveOnEnemy(message, { r, data, chosen, applied });

  const existing = r.creatureId ? allCreatures().find(c => c.id === r.creatureId) : null;
  const snapshot = existing ? JSON.parse(JSON.stringify(existing)) : null; // for Undo
  const before = creatureFromFields(r, existing);
  const result = resolveShots(before, chosen, data.weapon);
  const saved = await saveCreature({ ...result.creature, id: before.id, name: before.name });
  logOutgoing(data.actorId, { target: saved.name, source: data.weapon?.name, totals: result.totals });

  const marks = Object.fromEntries(chosen.map(h => [h.n, saved.name]));
  await message.setFlag("ranger", "applied", { ...applied, ...marks });

  await ChatMessage.create({
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    speaker: { alias: "RANGER" },
    content: reportHtml({ data, saved, result, chosen }),
    flags: { ranger: {
      creature: saved.id,
      resolve: { attack: message.id, creatureId: saved.id, before: snapshot, after: JSON.parse(JSON.stringify(saved)), shots: chosen.map(h => h.n), prior: Object.fromEntries(chosen.filter(h => applied[h.n]).map(h => [h.n, applied[h.n]])) }
    } }
  });
}

/** One line for an enemy in the Resolve window. */
const enemyLabel = (actor, name, suffix = "") => `${name}${suffix} (${actor.type === "vehicle" ? `vehicle, Armor HP ${Object.values(actor.system.chunks ?? {}).reduce((n, c) => n + (c.value ?? 0), 0)}` : `${actor.type === "ranger" ? "Ranger, " : ""}HP ${actor.system.health?.hp?.value ?? 0}`})`;

/** Enemies with a token on this scene, for the Resolve window. */
export const sceneEnemies = () => ((typeof canvas === "undefined" ? null : canvas)?.tokens?.placeables ?? []).filter(t => ["npc", "vehicle", "ranger"].includes(t.actor?.type)).map(t => ({ uuid: t.actor.uuid, label: enemyLabel(t.actor, t.name) }));

/** Enemy, vehicle and player character actors in the world with no token on this scene, so they can be resolved against too. */
export const otherEnemies = () => {
  const tokenActors = new Set(((typeof canvas === "undefined" ? null : canvas)?.tokens?.placeables ?? []).filter(t => t.actor).map(t => t.actor.id));
  return Array.from(game.actors?.contents ?? (Array.isArray(game.actors) ? game.actors : [])).filter(a => ["npc", "vehicle", "ranger"].includes(a.type) && !tokenActors.has(a.id))
    .map(a => ({ uuid: a.uuid, label: enemyLabel(a, a.name, ", not in this scene") })).sort((x, y) => x.label.localeCompare(y.label));
};

/** The hits go onto an enemy's own sheet. The report is still GM-only, with an Undo that puts its numbers back. */
async function resolveOnEnemy(message, { r, data, chosen, applied }) {
  const target = fromUuidSync(r.npcUuid);
  if (!target) return ui.notifications.warn("That enemy can't be found any more.");
  if (target.type === "vehicle") { // chunks and complications; the card goes to GMs only
    await applyVehicleHits(target, target, chosen.map(h => ({ damage: h.damage, pen: h.pen })), { antiArmor: !!data.weapon?.antiArmor, whisper: game.users.filter(u => u.isGM).map(u => u.id), source: data.weapon?.name ?? "Resolve" });
    await message.setFlag("ranger", "applied", { ...applied, ...Object.fromEntries(chosen.map(h => [h.n, target.name])) });
    return;
  }
  const current = targetFromActor(target);
  const result = resolveShots(current, chosen, data.weapon);
  const c = result.creature;
  const snap = t => ({ hp: t.hp.value, armor: t.armor.value, shield: t.shield.value, shieldAb: t.shield.ablative.value, ablative: t.armor.ablative.value });
  await target.update(damageUpdate(current, c), { rangerLog: { kind: "in", source: `${data.actor}: ${data.weapon?.name ?? "attack"}` } });
  logOutgoing(data.actorId, { target: target.name, source: data.weapon?.name, totals: result.totals });
  const marks = Object.fromEntries(chosen.map(h => [h.n, target.name]));
  await message.setFlag("ranger", "applied", { ...applied, ...marks });
  await ChatMessage.create({
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    speaker: { alias: "RANGER" },
    content: reportHtml({ data, saved: { name: target.name }, result, chosen }),
    flags: { ranger: { resolve: { attack: message.id, npcUuid: target.uuid, before: snap(current), after: snap(c), shots: chosen.map(h => h.n), prior: Object.fromEntries(chosen.filter(h => applied[h.n]).map(h => [h.n, applied[h.n]])) } } }
  });
}

const sameCreature = (a, b) => !!a && !!b && JSON.stringify([a.shield, a.armor, a.hp, !!a.defeated]) === JSON.stringify([b.shield, b.armor, b.hp, !!b.defeated]);

/**
 * Undo a resolve: put the creature back as it was (or remove it if that resolve created it) and free the shots
 * on the attack card so they can be resolved again. Refused if the creature has changed since.
 */
export async function undoResolve(message, button) {
  if (!game.user.isGM) return;
  const r = message.getFlag("ranger", "resolve");
  if (!r || r.undone) return;
  if (r.npcUuid) return undoOnEnemy(message, r, button);
  const current = allCreatures().find(c => c.id === r.creatureId);
  if (current && !sameCreature(current, r.after)) {
    return ui.notifications.warn(`${current.name} has changed since this resolve (another attack or edit), so it can't be undone automatically.`);
  }
  if (r.before) await saveCreature(r.before);
  else if (current) await removeCreature(r.creatureId);
  const attackMsg = game.messages.get(r.attack);
  if (attackMsg) {
    const applied = { ...(attackMsg.getFlag("ranger", "applied") ?? {}) };
    for (const n of r.shots) { if (r.prior?.[n]) applied[n] = r.prior[n]; else delete applied[n]; }
    await attackMsg.unsetFlag("ranger", "applied");
    if (Object.keys(applied).length) await attackMsg.setFlag("ranger", "applied", applied);
    const rec = attackMsg.getFlag("ranger", "attack");
    logOutgoing(rec?.actorId, { undo: true, target: r.after?.name ?? r.before?.name, source: rec?.weapon?.name });
  }
  await message.setFlag("ranger", "resolve", { ...r, undone: true });
  if (button) { button.disabled = true; button.textContent = "Undone"; }
  ui.notifications.info(r.before ? `Restored ${r.before.name} to how it was.` : `Removed ${r.after.name} (this resolve created it).`);
}

async function undoOnEnemy(message, r, button) {
  const target = fromUuidSync(r.npcUuid);
  if (!target) return ui.notifications.warn("That enemy can't be found any more.");
  const h = target.system.health;
  if (h.hp.value !== r.after.hp || h.armorHp.value !== r.after.armor || h.shieldHp.value !== r.after.shield || (h.shieldAblative?.value ?? 0) !== (r.after.shieldAb ?? h.shieldAblative?.value ?? 0) || (h.ablative?.value ?? 0) !== r.after.ablative) {
    return ui.notifications.warn(`${target.name} has changed since this resolve (another attack or edit), so it can't be undone automatically.`);
  }
  await target.update({ "system.health.hp.value": r.before.hp, "system.health.armorHp.value": r.before.armor, "system.health.shieldHp.value": r.before.shield, ...(r.before.shieldAb != null && h.shieldAblative?.max > 0 ? { "system.health.shieldAblative.value": r.before.shieldAb } : {}), ...(h.ablative?.max > 0 ? { "system.health.ablative.value": r.before.ablative } : {}) }, { rangerLog: { kind: "undo", source: "Undo" } });
  const attackMsg = game.messages.get(r.attack);
  if (attackMsg) {
    const applied = { ...(attackMsg.getFlag("ranger", "applied") ?? {}) };
    for (const n of r.shots) { if (r.prior?.[n]) applied[n] = r.prior[n]; else delete applied[n]; }
    await attackMsg.unsetFlag("ranger", "applied");
    if (Object.keys(applied).length) await attackMsg.setFlag("ranger", "applied", applied);
    const rec = attackMsg.getFlag("ranger", "attack");
    logOutgoing(rec?.actorId, { undo: true, target: target.name, source: rec?.weapon?.name });
  }
  await message.setFlag("ranger", "resolve", { ...r, undone: true });
  if (button) { button.disabled = true; button.textContent = "Undone"; }
  ui.notifications.info(`Restored ${target.name} to how it was.`);
}

function reportHtml({ data, saved, result, chosen }) {
  const c = result.creature;
  const rows = result.hits.map(h => `
    <tr><td>${h.n}</td><td>${damageNumber(h.damage, [...(chosen.find(c => c.n === h.n)?.source ?? []), ...h.steps])}</td><td>${h.shield ? `−${h.shield}` : h.shieldAblative ? `−${h.shieldAblative} ablative` : "–"}</td><td>${h.armor ? `−${h.armor}` : h.ablative ? `−${h.ablative} ablative` : "–"}</td><td>${h.hp ? `<strong>−${h.hp}</strong>` : "–"}</td></tr>`).join("");
  const flags = [];
  if (result.staggered) flags.push("Staggered: took HP damage, so it can't Advance on its next turn.");
  if (result.lostHalfAction) flags.push("Lost a half action to penetration (doesn't stack).");
  if (result.down) flags.push(`HP is ${c.hp.value}: at 0 or below.`);
  const check = (data.weapon.notes ?? []).length
    ? `<p class="check-hand"><strong>⚠ Check by hand:</strong> ${data.weapon.notes.map(n => {
        const t = typeof n === "string" ? { name: n, effect: "" } : n;
        return `<span class="chip check-tag" data-tooltip="${esc(t.effect || "No rules text found for this tag.")}">${esc(t.name)}</span>`;
      }).join(" ")}</p>` : "";
  return `
  <div class="ranger-resolve-card">
    <header><strong>${esc(saved.name)}</strong><span>${esc(data.weapon.name)} (${esc(data.actor)}), ${chosen.length} hit${chosen.length === 1 ? "" : "s"}</span></header>
    <table><thead><tr><th>Shot</th><th>Dmg</th><th>Shield</th><th>Armor</th><th>HP</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="now">Now: Shield ${pool(c.shield.value, c.shield.max)}${c.shield.ablative?.max > 0 ? ` (ablative ${pool(c.shield.ablative.value, c.shield.ablative.max)})` : ""}${c.armor.ablative?.max > 0 ? ` · Ablative ${pool(c.armor.ablative.value, c.armor.ablative.max)}` : ""} · Armor ${pool(c.armor.value, c.armor.max)} · HP ${pool(c.hp.value, c.hp.max)}</p>
    ${flags.map(f => `<p class="flag">${esc(f)}</p>`).join("")}
    ${check}
    <div class="report-buttons">
      ${result.down && saved.id ? `<button type="button" data-ranger-defeat="${esc(saved.id)}">Mark defeated</button>` : ""}
      <button type="button" data-ranger-undo-resolve>Undo</button>
    </div>
  </div>`;
}

/** Mark a creature defeated and post the GM-only "Announce defeat" box for it. */
export async function defeat(id) {
  const c = await markDefeated(id);
  if (c) await postDefeatBox(c);
  return c;
}

/** The "Mark defeated" button on a report card. */
export async function defeatFromCard(id, button) {
  if (!game.user.isGM) return;
  const c = await defeat(id);
  if (button) { button.disabled = true; button.textContent = c ? `${c.name} defeated` : "Not found"; }
}

/** A box, whispered to GMs only, with a button that tells the players the creature died. */
async function postDefeatBox(c) {
  await ChatMessage.create({
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    speaker: { alias: "RANGER" },
    content: `<div class="ranger-resolve-card defeat-box"><span><strong>${esc(c.name)}</strong> marked defeated.</span><button type="button" data-ranger-announce data-name="${esc(c.name)}">Announce defeat</button></div>`
  });
}

/** Tell everyone the creature is dead. Pass the box's message so the button stays used after a refresh. */
export async function announceDefeat(name, message, button) {
  if (!game.user.isGM) return;
  if (button) { button.disabled = true; button.textContent = "Announced"; }
  await ChatMessage.create({ speaker: { alias: "RANGER" }, content: `<div class="ranger-defeat-announce"><strong>${esc(name)}</strong> is defeated.</div>` });
  await message?.setFlag?.("ranger", "announced", true);
}
