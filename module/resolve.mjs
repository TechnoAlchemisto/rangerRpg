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
    creatures, defaultName: nextName(), onDefeat: id => markDefeated(id)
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
    <tr class="why"><td></td><td colspan="4">${h.steps.map(esc).join(" ")}</td></tr>`).join("");
  const flags = [];
  if (result.staggered) flags.push("Staggered: took HP damage, so it can't Advance on its next turn.");
  if (result.lostHalfAction) flags.push("Lost a half action to penetration (doesn't stack).");
  if (result.down) flags.push(`HP is ${c.hp.value}: at 0 or below.`);
  const check = (data.weapon.notes ?? []).length ? `<p class="note">Check by hand: ${data.weapon.notes.map(esc).join(", ")}.</p>` : "";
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

/** The "Mark defeated" button on a report card. */
export async function defeatFromCard(id, button) {
  if (!game.user.isGM) return;
  const c = await markDefeated(id);
  if (button) { button.disabled = true; button.textContent = c ? `${c.name} defeated` : "Not found"; }
}
