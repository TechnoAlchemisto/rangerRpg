import { esc } from "../util.mjs";
import { MOD_KEYS, SLOTS, cleanModifiers, effectiveModifiers } from "../modifiers.mjs";
import { RANGER } from "../config.mjs";

/** "Advanced modifiers": the stats an item changes while it is equipped, its slot, and whether it weighs nothing when worn. */
export async function editModifiers(item) {
  const s = item.system, mods = effectiveModifiers(item), isGear = item.type !== "armor";
  const content = `<div class="ranger-mods">
    <p class="hint">Applies only while this item is equipped. Use negative numbers for penalties.${item.type === "armor" ? " Numbers in the armor's tags (-2 Speed) are already counted; a number here replaces the tag's for that stat." : ""}</p>
    <div class="fields two">${MOD_KEYS.map(k => `<label>${esc(RANGER.bonusStats[k])}<input type="number" name="mod:${k}" value="${mods[k] ?? 0}" step="1"></label>`).join("")}</div>
    ${isGear ? `<label>Slot <select name="modSlot">${Object.entries(SLOTS).map(([v, l]) => `<option value="${v}" ${(s.modSlot ?? "") === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
    <label class="check"><input type="checkbox" name="zeroLoadEquipped" ${s.zeroLoadEquipped ? "checked" : ""}> Load is 0 while equipped</label>` : ""}
  </div>`;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: `Advanced modifiers: ${item.name}` }, classes: ["ranger-roll"], position: { width: 420 }, rejectClose: false, content,
    buttons: [
      { action: "save", label: "Save", icon: "fa-solid fa-check", default: true, callback: (ev, button) => {
        const f = button.form, modifiers = {};
        for (const k of MOD_KEYS) modifiers[k] = f.elements[`mod:${k}`]?.value;
        return { modifiers: cleanModifiers(modifiers), modSlot: f.elements.modSlot?.value ?? "", zeroLoadEquipped: !!f.elements.zeroLoadEquipped?.checked };
      } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!result) return false;
  const update = {};
  if (isGear) Object.assign(update, { "system.modSlot": result.modSlot, "system.zeroLoadEquipped": result.zeroLoadEquipped });
  // an object update merges, so each stat is set or removed on its own
  for (const k of MOD_KEYS) update[k in result.modifiers ? `system.modifiers.${k}` : `system.modifiers.-=${k}`] = k in result.modifiers ? result.modifiers[k] : null;
  await item.update(update);
  return true;
}
