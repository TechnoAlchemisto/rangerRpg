import { COMPLICATIONS, TIERS, TIER_LABEL, effectiveSpeed, isDestroyed, isDisabled, planVehicleDamage, reinforcedOf, rollComplication, tableText } from "./vehicles.mjs";
import { esc } from "./util.mjs";

const pct = (v, m) => (m > 0 ? Math.min(100, Math.max(0, Math.round((100 * v) / m))) : 0);

/** What a vehicle block on a sheet shows, for a vehicle Item or a vehicle Actor. */
export function vehicleView(doc) {
  const v = vehicleOf(doc), s = doc.system;
  return {
    id: doc.id, name: doc.name, speed: s.speed, effSpeed: effectiveSpeed(v), reduced: effectiveSpeed(v) !== s.speed, armorRating: s.armorRating, tags: s.tags, weapons: s.weapons,
    reinforced: v.reinforced, disabled: isDisabled(v), destroyed: isDestroyed(v), desc: s.stats?.Description ?? s.description ?? "",
    cost: s.cost, note: s.note, ignoreLoad: !!s.ignoreLoad,
    totalMax: TIERS.reduce((n, k) => n + (Number(s.chunks[k].max) || 0), 0),
    chunks: TIERS.map(k => ({ key: k, label: TIER_LABEL[k], value: s.chunks[k].value, max: s.chunks[k].max, pct: pct(s.chunks[k].value, s.chunks[k].max) })),
    complications: (s.complications ?? []).map(k => ({ key: k, label: COMPLICATIONS[k]?.label ?? k, text: COMPLICATIONS[k]?.text ?? "", clearable: k !== "destroyed" }))
  };
}

/** The pure rules want a plain vehicle; this reads one off an Item or a vehicle Actor. */
export const vehicleOf = item => ({
  name: item.name, speed: item.system.speed, armorRating: item.system.armorRating, reinforced: reinforcedOf(item.system.tags),
  chunks: JSON.parse(JSON.stringify(item.system.chunks)), complications: [...(item.system.complications ?? [])]
});

async function promptVehicleDamage(name) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: `${name} takes damage` }, classes: ["ranger-roll"], position: { width: 380 }, rejectClose: false,
    content: `<div class="roll-form">
      <label>Hits <input type="number" name="hits" value="1" min="1" step="1"></label>
      <label>Damage per hit <input type="number" name="damage" value="" min="0" step="1" autofocus></label>
      <label>Penetration <input type="number" name="pen" value="0" min="0" step="1"></label>
      <label class="check"><input type="checkbox" name="antiArmor"> Anti-Armor (doubles the damage, not the Pen)</label>
      <p class="hint">Penetration is added to all damage dealt to a vehicle. Reinforced vehicles ignore hits that don't penetrate.</p>
    </div>`,
    buttons: [
      { action: "apply", label: "Apply damage", default: true, callback: (ev, b) => { const f = b.form.elements; return { hits: Number(f.hits.value), damage: Number(f.damage.value), pen: Number(f.pen.value), antiArmor: f.antiArmor.checked }; } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
}

/** Hit a vehicle: update its chunks and post what happened. Complications are rolled afterwards with the card's buttons. */
export async function vehicleDamage(actor, item) {
  const o = await promptVehicleDamage(item.name);
  if (!o) return;
  if (!(o.damage > 0)) return ui.notifications.warn("Enter how much damage each hit does.");
  const hits = Array.from({ length: Math.max(1, Math.trunc(o.hits) || 1) }, () => ({ damage: o.damage, pen: o.pen }));
  await applyVehicleHits(actor, item, hits, { antiArmor: o.antiArmor });
}

/**
 * Put hits ([{ damage, pen }]) on a vehicle and post what happened. Used by Take damage, by an NPC attack's Apply Damage button and by
 * the GM's Resolve (which whispers it). `from` is the attack message these hits came from, so they can't be applied twice.
 */
export async function applyVehicleHits(actor, item, hits, { antiArmor = false, whisper, from, source } = {}) {
  const plan = planVehicleDamage(vehicleOf(item), hits, { antiArmor });
  await item.update({ "system.chunks": plan.chunks, "system.complications": plan.complications });
  const events = plan.events.map(e => ({ tier: e.tier, extra: !!e.extra, n: e.n }));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    ...(whisper ? { whisper } : {}),
    content: damageCard({ item, plan, hits, source }),
    flags: { ranger: { vehicle: { actor: actor.id, item: item.id, uuid: item.uuid, events, done: {}, ...(from ? { from } : {}) } } }
  });
  return plan;
}

/** The Roll complication button on a damage card: rolls the d4 for that chunk and applies the result. */
export async function rollComplicationFromMessage(message, button) {
  const f = message.getFlag("ranger", "vehicle");
  const i = Number(button.dataset.event);
  const ev = f?.events?.[i];
  if (!ev || f.done?.[i]) return;
  // a standalone vehicle is its own document; a vehicle on a character is an item of theirs
  const found = f.uuid ? fromUuidSync(f.uuid) : null;
  const actor = found?.documentName === "Actor" ? found : game.actors.get(f.actor), item = found ?? actor?.items.get(f.item);
  if (!actor || !item) return ui.notifications.warn("That vehicle or character can't be found any more.");
  if (!game.user.isGM && !actor.isOwner) return;
  button.disabled = true; // a double click can't roll twice
  const roll = await new Roll("1d4").evaluate();
  const res = rollComplication(item.system.complications, ev.tier, roll.total);
  await message.setFlag("ranger", "vehicle", { ...f, done: { ...f.done, [i]: { roll: res.roll, key: res.key } } });
  await item.update({ "system.complications": res.complications });
  button.textContent = `Rolled ${res.roll} on the d4`;
  const c = COMPLICATIONS[res.key];
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="ranger-resolve-card vehicle-damage"><header><strong>${esc(item.name)}</strong><span>${TIER_LABEL[ev.tier]} complication${ev.extra ? " (extra)" : ""}</span></header>
      <p class="tohit">d4 rolled <strong>${res.roll}</strong> on the ${TIER_LABEL[ev.tier]} table: <strong>${esc(c.label)}</strong></p>
      <p>${esc(c.text)}</p></div>`,
    rolls: [roll]
  });
}

function damageCard({ item, plan, hits, source }) {
  const rows = plan.hits.map(h => `<li><strong>Hit ${h.n}:</strong> ${h.steps.map(esc).join(" ")}</li>`).join("");
  const events = plan.events.map((e, i) => `<li><strong>${TIER_LABEL[e.tier]} complication${e.extra ? " (extra, several chunks removed at once)" : ""}</strong>
    <button type="button" data-ranger-vcomp data-event="${i}" data-tooltip="${esc(`${TIER_LABEL[e.tier]} table (d4) ${tableText(e.tier)}`)}">Roll d4: ${TIER_LABEL[e.tier]} complication</button></li>`).join("");
  const now = TIERS.map(k => `${TIER_LABEL[k]} ${plan.chunks[k].value} / ${plan.chunks[k].max}`).join(" · ");
  return `<div class="ranger-resolve-card vehicle-damage">
    <header><strong>${esc(item.name)} takes damage</strong><span>${source ? `${esc(source)}: ` : ""}${plan.hits.length} hit${plan.hits.length === 1 ? "" : "s"}${hits.every(h => h.damage === hits[0].damage && h.pen === hits[0].pen) ? ` of ${hits[0].damage}, Pen ${hits[0].pen}` : ""}</span></header>
    <ul class="vsteps">${rows}</ul>
    <p class="now">Now: ${esc(now)}</p>
    ${events ? `<ul class="vevents">${events}</ul>` : ""}
    ${plan.complications.includes("destroyed") ? `<p class="flag">The vehicle is destroyed. It can't be repaired.</p>` : plan.complications.includes("disabled") ? `<p class="flag">The vehicle is Disabled and can't be operated until it is repaired.</p>` : ""}
  </div>`;
}

/** Take one complication off by hand (it was repaired, or the GM says so). */
export async function clearComplication(actor, item, key) {
  const left = (item.system.complications ?? []).filter(k => k !== key);
  await item.update({ "system.complications": left });
}

export { effectiveSpeed };
