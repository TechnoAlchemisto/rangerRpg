const { DialogV2 } = foundry.applications.api;

import { esc } from "../util.mjs";

/**
 * Dual wielding a weapon with several fire modes (a LeMont with its .44 and its shotgun, say): pick which one each hand fires.
 * `hands` = [{ name, options: [{ id, label }], selected }]. Resolves to the chosen id for each hand, or null if cancelled.
 */
export function promptDualProfiles(hands) {
  const rows = hands.map((h, i) => `<div class="form-group"><label>Hand ${i + 1}: ${esc(h.name)}</label>
    <div class="form-fields"><select name="hand${i}">${h.options.map(o => `<option value="${esc(o.id)}" ${o.id === h.selected ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div></div>`).join("");
  return DialogV2.wait({
    window: { title: "Dual wield: which fire mode?" },
    content: `<p class="hint">Each hand can fire either mode of its weapon: the same mode twice, or one of each.</p>${rows}`,
    rejectClose: false,
    buttons: [
      { action: "go", label: "Attack", default: true, callback: (event, button) => hands.map((_, i) => button.form.elements[`hand${i}`].value) },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
}
