import { weaponInfo } from "./gear/weapon.mjs";
import { esc } from "./util.mjs";

/**
 * Reload rules (Combat Actions + gear tags):
 *  - Reload is a Half Action that refills the weapon from your inventory.
 *  - Partial Reload X: each reload only restores X rounds.
 *  - Long Reload X: the Reload action must be used X times before the weapon is loaded.
 * Pure function: `info` comes from weaponInfo(), `actions` is how many Reload actions are spent now.
 */
export function planReload(info, actions = 1) {
  if (info.capMax == null) return { ok: false, reason: `${info.name} doesn't hold ammunition.` };
  const missing = info.capMax - info.rounds;
  const progress = info.reloadProgress ?? 0;
  if (missing <= 0) return { ok: false, reason: `${info.name} is already full.` };

  const need = info.longReload > 1 ? info.longReload : 0;
  const gainWhenLoaded = info.partial ? Math.min(info.partial, missing) : missing;
  const spent = Math.max(1, Math.trunc(actions) || 1);

  if (need) {
    const total = Math.min(need, progress + spent);
    if (total < need) return { ok: true, complete: false, added: 0, rounds: info.rounds, progress: total, need, spent };
    return { ok: true, complete: true, added: gainWhenLoaded, rounds: info.rounds + gainWhenLoaded, progress: 0, need, spent };
  }
  return { ok: true, complete: true, added: gainWhenLoaded, rounds: info.rounds + gainWhenLoaded, progress: 0, need: 0, spent: 1 };
}

/** Text for the Reload button's tooltip. */
export function reloadHint(info) {
  const bits = [];
  if (info.longReload > 1) bits.push(`Long Reload ${info.longReload}: use the Reload action ${info.longReload} times`);
  if (info.partial) bits.push(`Partial Reload ${info.partial}: restores ${info.partial} rounds per reload`);
  return bits.join(". ") || "Refills the weapon to capacity";
}

/** Ask how many Reload actions are being spent on a Long Reload weapon. Resolves to a number, or null if cancelled. */
export async function promptLongReload({ name, need, progress }) {
  const { DialogV2 } = foundry.applications.api;
  const remaining = Math.max(1, need - progress);
  const content = `
    <div class="reload-prompt">
      <p><strong>${esc(name)}</strong> has <strong>Long Reload ${need}</strong>: the Reload action must be used ${need} times before it is loaded.</p>
      <p class="progress-line">Progress so far: <strong>${progress} of ${need}</strong></p>
      <label>Reload actions spent now
        <span class="stepper">
          <button type="button" data-step="-1" aria-label="Fewer">−</button>
          <input type="number" name="actions" value="1" min="1" max="${remaining}" step="1" autofocus>
          <button type="button" data-step="1" aria-label="More">+</button>
        </span>
      </label>
      <p class="hint">Each Reload is a Half Action, so one turn can hold two of them.</p>
      <p class="preview" data-role="preview"></p>
    </div>`;
  return DialogV2.wait({
    window: { title: `Reload: ${name}` },
    classes: ["ranger-roll", "ranger-reload"],
    position: { width: 400 },
    content, rejectClose: false,
    buttons: [
      { action: "go", label: "Reload", icon: "fa-solid fa-rotate", default: true, callback: (ev, button) => Math.trunc(Number(button.form.elements.actions.value)) || 1 },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element, input = root.querySelector("[name=actions]"), preview = root.querySelector("[data-role=preview]");
      const sync = () => {
        let n = Math.trunc(Number(input.value)) || 1;
        n = Math.min(Math.max(1, n), remaining);
        const total = progress + n;
        preview.textContent = total >= need ? `${total} of ${need}: the weapon will be loaded.` : `${total} of ${need}: still reloading, ${need - total} more needed.`;
        preview.classList.toggle("done", total >= need);
        return n;
      };
      root.querySelectorAll("[data-step]").forEach(b => b.addEventListener("click", () => { input.value = Math.min(remaining, Math.max(1, (Math.trunc(Number(input.value)) || 1) + Number(b.dataset.step))); sync(); }));
      input.addEventListener("input", sync);
      sync();
    }
  });
}

/** Reload one of an actor's weapons: prompt if needed, update the Item, post a short chat message. */
export async function reloadWeapon(actor, item) {
  if (item.system.broken) return ui.notifications.warn(`${item.name} is broken and can't be reloaded until it's repaired.`);
  const info = weaponInfo(item, { body: actor.system.attrs.body });
  if (info.capMax == null) return ui.notifications.warn(`${item.name} has no capacity set. Enter a capacity first.`);
  if (info.capMax - info.rounds <= 0) return ui.notifications.info(`${item.name} is already full.`);

  let actions = 1;
  if (info.longReload > 1) {
    actions = await promptLongReload({ name: item.name, need: info.longReload, progress: info.reloadProgress });
    if (actions === null || actions === undefined) return;
  }
  const plan = planReload(info, actions);
  if (!plan.ok) return ui.notifications.info(plan.reason);

  await item.update({ "system.rounds": plan.rounds, "system.reloadProgress": plan.progress });
  const text = plan.complete
    ? `reloads <em>${esc(item.name)}</em>${plan.need ? ` (Long Reload ${plan.need} complete)` : ""}: +${plan.added} round${plan.added === 1 ? "" : "s"}, now ${plan.rounds} / ${info.capMax}.`
    : `works on reloading <em>${esc(item.name)}</em>: ${plan.progress} of ${plan.need} Reload actions done.`;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><strong>${esc(actor.name)}</strong> ${text}</p>` });
}

/** Throw away the reload progress on a weapon. */
export const cancelReload = item => item.update({ "system.reloadProgress": 0 });
