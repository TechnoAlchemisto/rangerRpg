import { promptResolve } from "./apps/resolve-dialog.mjs";
import { activeCreatures, allCreatures, creatureFromFields, markDefeated, nextName, saveCreature } from "./creatures.mjs";
import { resolveShots } from "./damage.mjs";
import { esc } from "./util.mjs";

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

/** Resolve a posted attack against a creature. GM only; the report is whispered to GMs. */
export async function resolveFromMessage(message) {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can resolve attacks.");
  const data = message.getFlag("ranger", "attack");
  const hits = (data?.shots ?? []).filter(s => s.hit && s.damage != null);
  if (!hits.length) return ui.notifications.info("That attack has no hits to resolve.");

  const applied = message.getFlag("ranger", "applied") ?? {};
  const creatures = activeCreatures();
  const r = await promptResolve({
    title: `Resolve attack: ${data.weapon.name}`, weaponName: data.weapon.name,
    hits: hits.map(h => ({ n: h.n, damage: h.damage, pen: h.pen, appliedTo: applied[h.n] ?? null })),
    creatures, defaultName: nextName(), onDefeat: defeat
  });
  if (!r) return;
  const chosen = hits.filter(h => r.shots.includes(h.n));
  if (!chosen.length) return ui.notifications.warn("No shots were selected.");

  const existing = r.creatureId ? allCreatures().find(c => c.id === r.creatureId) : null;
  const before = creatureFromFields(r, existing);
  const result = resolveShots(before, chosen, data.weapon);
  const saved = await saveCreature({ ...result.creature, id: before.id, name: before.name });

  const marks = Object.fromEntries(chosen.map(h => [h.n, saved.name]));
  await message.setFlag("ranger", "applied", { ...applied, ...marks });

  await ChatMessage.create({
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    speaker: { alias: "RANGER" },
    content: reportHtml({ data, saved, result, chosen }),
    flags: { ranger: { creature: saved.id } }
  });
}

function reportHtml({ data, saved, result, chosen }) {
  const c = result.creature;
  const rows = result.hits.map(h => `
    <tr><td>${h.n}</td><td>${h.damage}</td><td>${h.shield ? `−${h.shield}` : "–"}</td><td>${h.armor ? `−${h.armor}` : "–"}</td><td>${h.hp ? `<strong>−${h.hp}</strong>` : "–"}</td></tr>
    <tr class="why"><td></td><td colspan="4">${(chosen.find(c => c.n === h.n)?.source ?? []).map(l => `<em>${esc(l)}</em>`).join("<br>")}${(chosen.find(c => c.n === h.n)?.source ?? []).length ? "<br>" : ""}${h.steps.map(esc).join(" ")}</td></tr>`).join("");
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
    <p class="now">Now: Shield ${pool(c.shield.value, c.shield.max)} · Armor ${pool(c.armor.value, c.armor.max)} · HP ${pool(c.hp.value, c.hp.max)}</p>
    ${flags.map(f => `<p class="flag">${esc(f)}</p>`).join("")}
    ${check}
    ${result.down ? `<button type="button" data-ranger-defeat="${esc(saved.id)}">Mark defeated</button>` : ""}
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
