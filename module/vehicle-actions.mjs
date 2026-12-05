import { COMPLICATIONS, TIERS, TIER_LABEL, facilityRepair, fieldRepair, effectiveSpeed, isDestroyed, planVehicleDamage, reinforcedOf, repairCost } from "./vehicles.mjs";
import { esc } from "./util.mjs";

/** The pure rules want a plain vehicle; this reads one off an Item. */
export const vehicleOf = item => ({
  name: item.name, speed: item.system.speed, armorRating: item.system.armorRating, reinforced: reinforcedOf(item.system.tags),
  chunks: JSON.parse(JSON.stringify(item.system.chunks)), complications: [...(item.system.complications ?? [])]
});

const post = (actor, content) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content });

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

/** Hit a vehicle: update its chunks, roll any complications and post what happened. */
export async function vehicleDamage(actor, item) {
  const o = await promptVehicleDamage(item.name);
  if (!o) return;
  if (!(o.damage > 0)) return ui.notifications.warn("Enter how much damage each hit does.");
  const hits = Array.from({ length: Math.max(1, Math.trunc(o.hits) || 1) }, () => ({ damage: o.damage, pen: o.pen }));
  const roll = await new Roll(`${hits.length * 6}d4`).evaluate();
  const queue = roll.dice.flatMap(d => (d.results ?? [d.total]).map(x => (typeof x === "number" ? x : x.result)));
  const v = vehicleOf(item);
  const before = JSON.parse(JSON.stringify(v.chunks));
  const plan = planVehicleDamage(v, hits, { antiArmor: o.antiArmor }, () => queue.shift() ?? 4);
  await item.update({ "system.chunks": plan.chunks, "system.complications": plan.complications });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: damageCard({ item, plan, before, o }), rolls: queue.length < roll.dice.length ? [roll] : []
  });
}

function damageCard({ item, plan, before, o }) {
  const rows = plan.hits.map(h => `<li><strong>Hit ${h.n}:</strong> ${h.steps.map(esc).join(" ")}</li>`).join("");
  const events = plan.events.map(e => {
    const c = COMPLICATIONS[e.key];
    return `<li><strong>${TIER_LABEL[e.tier]} complication${e.extra ? " (extra, several chunks removed at once)" : ""}</strong> (rolled ${e.roll}): ${esc(c.text)}</li>`;
  }).join("");
  const now = TIERS.map(k => `${TIER_LABEL[k]} ${plan.chunks[k].value} / ${plan.chunks[k].max}`).join(" · ");
  return `<div class="ranger-resolve-card vehicle-damage">
    <header><strong>${esc(item.name)} takes damage</strong><span>${plan.hits.length} hit${plan.hits.length === 1 ? "" : "s"} of ${o.damage}, Pen ${o.pen}</span></header>
    <ul class="vsteps">${rows}</ul>
    <p class="now">Now: ${esc(now)}</p>
    ${events ? `<ul class="vevents">${events}</ul>` : ""}
    ${plan.complications.includes("destroyed") ? `<p class="flag">The vehicle is destroyed. It can't be repaired.</p>` : plan.complications.includes("disabled") ? `<p class="flag">The vehicle is Disabled and can't be operated until it is repaired.</p>` : ""}
  </div>`;
}

/** Two hours and a DC 10 Engineering check: fixes Light damage and Light complications. */
export async function vehicleFieldRepair(actor, item) {
  const fixed = fieldRepair(vehicleOf(item));
  await item.update({ "system.chunks": fixed.chunks, "system.complications": fixed.complications });
  await post(actor, `<p><strong>${esc(actor.name)}</strong> field repairs <em>${esc(item.name)}</em> (two hours, DC 10 Engineering): Light damage and Light complications are fixed.</p>`);
}

/** A facility with parts: everything back to full for $300 per 10 Armor HP. */
export async function vehicleFacilityRepair(actor, item) {
  const v = vehicleOf(item);
  if (isDestroyed(v)) return ui.notifications.warn(`${item.name} is destroyed and can't be repaired.`);
  const cost = repairCost(v);
  const go = await foundry.applications.api.DialogV2.confirm({
    window: { title: `Repair ${item.name}` },
    content: `<p>Restore ${esc(item.name)} to full Armor HP and clear every complication at a facility with parts? This takes a day and costs about <strong>$${cost.toLocaleString("en-US")}</strong> ($300 per 10 HP).</p>`,
    rejectClose: false
  });
  if (!go) return;
  const fixed = facilityRepair(v);
  await item.update({ "system.chunks": fixed.chunks, "system.complications": fixed.complications });
  await post(actor, `<p><strong>${esc(actor.name)}</strong> has <em>${esc(item.name)}</em> repaired at a facility for <strong>$${cost.toLocaleString("en-US")}</strong>. Full Armor HP, no complications.</p>`);
}

/** Take one complication off by hand (it was repaired, or the GM says so). */
export async function clearComplication(actor, item, key) {
  const left = (item.system.complications ?? []).filter(k => k !== key);
  await item.update({ "system.complications": left });
}

export { effectiveSpeed };
