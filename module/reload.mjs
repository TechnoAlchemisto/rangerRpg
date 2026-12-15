import { weaponInfo } from "./gear/weapon.mjs";
import { isBroken } from "./gear/condition.mjs";
import { getCatalog } from "./gear/catalog.mjs";
import { itemDocsFor } from "./gear/profiles.mjs";
import { ammoClassesIn, ammoSnapshot, compatibleStacks, pickDefaultStack, sameAmmo, standardAmmoName } from "./ammo.mjs";
import { esc } from "./util.mjs";
import { option } from "./options.mjs";

/**
 * Reload rules (Combat Actions + gear tags):
 *  - Reload is a Half Action that refills the weapon from your inventory.
 *  - Partial Reload X: each reload only restores X rounds.
 *  - Long Reload X: the Reload action must be used X times before the weapon is loaded.
 * Rounds come out of an ammo stack, so a reload can't add more than the stack has.
 * Pure function: `info` comes from weaponInfo(), `actions` is how many Reload actions are spent now,
 * `available` is how many rounds the chosen stack holds (Infinity when the weapon doesn't use tracked ammo).
 */
export function planReload(info, actions = 1, available = Infinity) {
  if (info.capMax == null) return { ok: false, reason: `${info.name} doesn't hold ammunition.` };
  const missing = info.capMax - info.rounds;
  const progress = info.reloadProgress ?? 0;
  if (missing <= 0) return { ok: false, reason: `${info.name} is already full.` };
  if (available <= 0) return { ok: false, reason: `There's no ammo left in that stack.` };

  const need = info.longReload > 1 ? info.longReload : 0;
  const gainWhenLoaded = Math.min(info.partial ? Math.min(info.partial, missing) : missing, available);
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

/**
 * Ask which ammo to load and, for a Long Reload weapon, how many Reload actions are being spent.
 * stacks: [{ id, name, current }]; resolves to { stackId, actions } or null if cancelled.
 */
export async function promptReload({ name, stacks, selected, longReload, rounds, loadedName, simple = false }) {
  const left = s => (s.current === Infinity ? "unlimited" : `${s.current} left`);
  const { DialogV2 } = foundry.applications.api;
  const need = longReload?.need ?? 0, progress = longReload?.progress ?? 0, remaining = Math.max(1, need - progress);
  const stackField = stacks.length > 1
    ? `<label>Load from
        <select name="stack">${stacks.map(s => `<option value="${esc(s.id)}" ${s.id === selected ? "selected" : ""}>${esc(s.name)} (${left(s)})</option>`).join("")}</select>
      </label>
      <p class="hint" data-role="swap" hidden></p>`
    : stacks.length ? `<input type="hidden" name="stack" value="${esc(stacks[0].id)}"><p>Loading <strong>${esc(stacks[0].name)}</strong> (${left(stacks[0])}).</p>` : "";
  const longField = need ? `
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
      <p class="preview" data-role="preview"></p>` : "";
  return DialogV2.wait({
    window: { title: `Reload: ${name}` },
    classes: ["ranger-roll", "ranger-reload"],
    position: { width: 420 },
    content: `<div class="reload-prompt">${stackField}${longField}</div>`, rejectClose: false,
    buttons: [
      { action: "go", label: "Reload", icon: "fa-solid fa-rotate", default: true,
        callback: (ev, button) => {
          const f = button.form.elements;
          return { stackId: f.stack?.value || null, actions: Math.trunc(Number(f.actions?.value)) || 1 };
        } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element, input = root.querySelector("[name=actions]"), preview = root.querySelector("[data-role=preview]");
      const select = root.querySelector("select[name=stack]"), swap = root.querySelector("[data-role=swap]");
      const sync = () => {
        if (input) {
          let n = Math.trunc(Number(input.value)) || 1;
          n = Math.min(Math.max(1, n), remaining);
          const total = progress + n;
          preview.textContent = total >= need ? `${total} of ${need}: the weapon will be loaded.` : `${total} of ${need}: still reloading, ${need - total} more needed.`;
          preview.classList.toggle("done", total >= need);
        }
        if (select && swap) {
          const picked = stacks.find(s => s.id === select.value);
          const switching = !simple && rounds > 0 && picked && !sameAmmo(picked.name, loadedName);
          swap.hidden = !switching;
          swap.textContent = switching ? `The ${rounds} round${rounds === 1 ? "" : "s"} of ${loadedName} in the weapon go back to your stack first.` : "";
        }
      };
      root.querySelectorAll("[data-step]").forEach(b => b.addEventListener("click", () => { input.value = Math.min(remaining, Math.max(1, (Math.trunc(Number(input.value)) || 1) + Number(b.dataset.step))); sync(); }));
      input?.addEventListener("input", sync);
      select?.addEventListener("change", sync);
      sync();
    }
  });
}

/** Put rounds back on the stack they came from, or start a new stack if that one is gone. */
async function returnRounds(actor, name, cls, n, catalog) {
  if (n <= 0) return;
  const stack = compatibleStacks(actor.items, cls).find(s => sameAmmo(s.name, name));
  if (stack) return stack.update({ "system.current": stack.system.current + n });
  const entry = catalog.table("ammo")?.items.find(i => sameAmmo(i.name, name));
  const doc = entry ? itemDocsFor(catalog.table("ammo"), entry)[0] : { name, type: "ammo", system: { container: "Loose", perRound: 0.05, current: 0 } };
  doc.system.current = n;
  await actor.createEmbeddedDocuments("Item", [doc]);
}

/**
 * Reload one of an actor's weapons from its ammo stacks: prompt if there's a choice to make,
 * update the weapon and the stack, post a short chat message. Weapons with no real ammo class
 * (grenades, batteries) just refill, as before.
 */
export async function reloadWeapon(actor, item) {
  if (isBroken(item)) return ui.notifications.warn(`${item.name} is broken and can't be reloaded until it's repaired.`);
  const info = weaponInfo(item, { body: actor.system.attrs.body });
  if (info.capMax == null) return ui.notifications.warn(`${item.name} has no capacity set. Enter a capacity first.`);
  if (info.capMax - info.rounds <= 0) return ui.notifications.info(`${item.name} is already full.`);

  const catalog = await getCatalog();
  const cls = info.ammoClass;
  const hasClass = !!cls && ammoClassesIn(catalog.table("ammo")).has(cls);
  const standardName = standardAmmoName(item.system.stats);
  const loadedName = item.system.loadedAmmo?.name ?? standardName;
  if (hasClass && option("simpleAmmo", actor)) return reloadSimple(actor, item, info, { cls, standardName, loadedName });
  const tracked = hasClass;

  let stack = null, actions = 1;
  if (tracked) {
    const stacks = compatibleStacks(actor.items, cls).filter(s => s.system.current > 0);
    if (!stacks.length) return ui.notifications.warn(`You have no ${cls} ammo to load. Add a stack in the Ammo section.`);
    stack = pickDefaultStack(stacks, { loadedName, standardName });
    if (stacks.length > 1 || info.longReload > 1) {
      const r = await promptReload({
        name: item.name, stacks: stacks.map(s => ({ id: s.id, name: s.name, current: s.system.current })), selected: stack.id,
        longReload: info.longReload > 1 ? { need: info.longReload, progress: info.reloadProgress } : null,
        rounds: info.rounds, loadedName
      });
      if (!r) return;
      stack = stacks.find(s => s.id === r.stackId) ?? stack; actions = r.actions;
    }
  } else if (info.longReload > 1) {
    const r = await promptReload({ name: item.name, stacks: [], selected: null, longReload: { need: info.longReload, progress: info.reloadProgress }, rounds: info.rounds, loadedName });
    if (!r) return;
    actions = r.actions;
  }

  // Changing ammo type: what's in the weapon goes back first, then the weapon is loaded from the new stack.
  const switching = tracked && info.rounds > 0 && !sameAmmo(stack.name, loadedName);
  const base = switching ? { ...info, rounds: 0 } : info;
  const plan = planReload(base, actions, stack ? stack.system.current : Infinity);
  if (!plan.ok) return ui.notifications.info(plan.reason);

  const stackLeft = stack ? stack.system.current - plan.added : 0;
  const update = { "system.rounds": plan.rounds, "system.reloadProgress": plan.progress };
  if (plan.complete && stack) update["system.loadedAmmo"] = ammoSnapshot(stack);
  if (plan.complete && switching) await returnRounds(actor, loadedName, cls, info.rounds, catalog);
  await item.update(update);
  if (plan.complete && stack) await stack.update({ "system.current": stackLeft });

  const what = stack ? ` of ${esc(stack.name)}` : "";
  const text = plan.complete
    ? `reloads <em>${esc(item.name)}</em>${plan.need ? ` (Long Reload ${plan.need} complete)` : ""}: +${plan.added} round${plan.added === 1 ? "" : "s"}${what}, now ${plan.rounds} / ${info.capMax}.${switching ? ` The ${info.rounds} round${info.rounds === 1 ? "" : "s"} of ${esc(loadedName)} went back to the stack.` : ""}${stack ? `<br>${stackLeft} left in the stack.` : ""}`
    : `works on reloading <em>${esc(item.name)}</em>: ${plan.progress} of ${plan.need} Reload actions done.`;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><strong>${esc(actor.name)}</strong> ${text}</p>` });
}

/**
 * Simple Ammo: standard ammo never runs out, and special ammo you have bought (an unlimited stack) never does either.
 * A reload only fills the weapon; nothing is taken from a stack.
 */
async function reloadSimple(actor, item, info, { cls, standardName, loadedName }) {
  const owned = compatibleStacks(actor.items, cls).filter(s => s.system.unlimited);
  const choices = [{ id: "_standard", name: standardName, current: Infinity }, ...owned.map(s => ({ id: s.id, name: s.name, current: Infinity }))];
  let pick = choices.find(c => sameAmmo(c.name, loadedName)) ?? choices[0], actions = 1;
  if (choices.length > 1 || info.longReload > 1) {
    const r = await promptReload({
      name: item.name, stacks: choices, selected: pick.id, simple: true,
      longReload: info.longReload > 1 ? { need: info.longReload, progress: info.reloadProgress } : null, rounds: info.rounds, loadedName
    });
    if (!r) return;
    pick = choices.find(c => c.id === r.stackId) ?? pick; actions = r.actions;
  }
  const switching = info.rounds > 0 && !sameAmmo(pick.name, loadedName);
  const plan = planReload(switching ? { ...info, rounds: 0 } : info, actions, Infinity);
  if (!plan.ok) return ui.notifications.info(plan.reason);
  const update = { "system.rounds": plan.rounds, "system.reloadProgress": plan.progress };
  if (plan.complete) update["system.loadedAmmo"] = pick.id === "_standard" ? null : ammoSnapshot(owned.find(s => s.id === pick.id));
  await item.update(update);
  const text = plan.complete
    ? `reloads <em>${esc(item.name)}</em>${plan.need ? ` (Long Reload ${plan.need} complete)` : ""}: +${plan.added} round${plan.added === 1 ? "" : "s"} of ${esc(pick.name)}, now ${plan.rounds} / ${info.capMax}.${switching ? ` The ${info.rounds} round${info.rounds === 1 ? "" : "s"} of ${esc(loadedName)} that were in it are swapped out.` : ""}`
    : `works on reloading <em>${esc(item.name)}</em>: ${plan.progress} of ${plan.need} Reload actions done.`;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><strong>${esc(actor.name)}</strong> ${text}</p>` });
}

/** Take the rounds out of a weapon and put them back on their stack. */
export async function unloadWeapon(actor, item) {
  const info = weaponInfo(item, { body: actor.system.attrs.body });
  if (!info.rounds) return ui.notifications.info(`${item.name} is already empty.`);
  const catalog = await getCatalog();
  const cls = info.ammoClass;
  const tracked = !!cls && ammoClassesIn(catalog.table("ammo")).has(cls) && !option("simpleAmmo", actor); // Simple Ammo: the rounds just go
  const name = item.system.loadedAmmo?.name ?? standardAmmoName(item.system.stats);
  if (tracked) await returnRounds(actor, name, cls, info.rounds, catalog);
  await item.update({ "system.rounds": 0, "system.reloadProgress": 0 });
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p><strong>${esc(actor.name)}</strong> unloads <em>${esc(item.name)}</em>${tracked ? `: ${info.rounds} round${info.rounds === 1 ? "" : "s"} of ${esc(name)} back in the stack.` : "."}</p>` });
}

/** Throw away the reload progress on a weapon. */
export const cancelReload = item => item.update({ "system.reloadProgress": 0 });
