const { DialogV2 } = foundry.applications.api;

import { esc } from "../util.mjs";

/** Add or edit an item's note. Resolves to the new text ("" clears it), or null if cancelled. */
export function promptNote(name, current = "") {
  return DialogV2.wait({
    window: { title: `Note: ${name}` },
    content: `<label>Note<textarea name="note" rows="4" style="width:100%" autofocus>${esc(current ?? "")}</textarea></label>`,
    rejectClose: false,
    buttons: [
      { action: "save", label: "Save", default: true, callback: (event, button) => String(button.form.elements.note.value ?? "").trim() },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
}
