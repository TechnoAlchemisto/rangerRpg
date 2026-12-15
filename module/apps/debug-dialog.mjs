const { DialogV2 } = foundry.applications.api;

import { OPTIONS } from "../options.mjs";
import { esc } from "../util.mjs";

/**
 * The debug switches. `opts` = { options: the optional rules now, isGM, logCount }.
 * Resolves to { save: debug flags, options: optional rules } or { purge: "mine" | "all" }, or null if cancelled.
 */
export function promptDebug(current, opts = {}) {
  const { options = {}, isGM = false, logCount = 0, name = "this character" } = opts;
  const box = (name, label, hint, on = current[name], off = false) => `<label class="check"><input type="checkbox" name="${name}" ${on ? "checked" : ""} ${off ? "disabled" : ""}> <span><strong>${label}</strong><br><small>${hint}</small></span></label>`;
  return DialogV2.wait({
    window: { title: "Debug settings" },
    classes: ["ranger-roll", "ranger-debug"],
    position: { width: 440 },
    content: `<div class="debug-prompt">
      ${box("malfunction", "Next attack malfunctions", "The next attack's natural d20 is a 1, then this switches itself off.")}
      ${box("crit", "Next attack crits", "The next attack's natural d20 is a 20, then this switches itself off.")}
      ${box("ignoreDualLimit", "Ignore dual wielding limits", "Any number of weapons can be marked as dual wielded, and a Dual Wield Attack rolls all of them.")}
      <hr>
      <p class="hint"><strong>Suppress alerts</strong> on this sheet</p>
      ${box("suppressLoad", "Load alerts", "Over Encumbered and Immobilized chips, their ! hovers (initiative, speed, abilities, Stealth, Athletics) and the backpack-dropped warning.")}
      ${box("suppressClumsy", "Clumsy alerts", "The ! next to Agility, Stealth and Athletics while clumsy armor is worn.")}
      ${box("suppressLevelUp", "Level up alert", "The ! next to Level up listing unspent Attribute, Skill and Certification points.")}
      <hr>
      <p class="hint"><strong>Optional rules</strong> for ${esc(name)} only. Other characters are not affected.</p>
      ${Object.entries(OPTIONS).map(([k, o]) => box(`opt_${k}`, o.label, o.hint, options[k])).join("")}
      <hr>
      <p class="hint"><strong>Damage log</strong>: ${logCount} entr${logCount === 1 ? "y" : "ies"} on this sheet. Purging cannot be undone.</p>
    </div>`,
    rejectClose: false,
    buttons: [
      { action: "save", label: "Save", icon: "fa-solid fa-check", default: true,
        callback: (ev, button) => {
          const f = button.form.elements;
return {
            save: { malfunction: f.malfunction.checked && !f.crit.checked, crit: f.crit.checked, ignoreDualLimit: f.ignoreDualLimit.checked, suppressLoad: f.suppressLoad.checked, suppressClumsy: f.suppressClumsy.checked, suppressLevelUp: f.suppressLevelUp.checked },
            options: Object.fromEntries(Object.keys(OPTIONS).map(k => [k, !!f[`opt_${k}`]?.checked]))
          };
        } },
      { action: "purgeMine", label: "Purge this damage log", icon: "fa-solid fa-trash", callback: () => ({ purge: "mine" }) },
      ...(isGM ? [{ action: "purgeAll", label: "Purge all damage logs", icon: "fa-solid fa-trash", callback: () => ({ purge: "all" }) }] : []),
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      // a natural 1 and a natural 20 can't both be forced
      const f = dialog.element.querySelector("form").elements;
      f.malfunction.addEventListener("change", () => { if (f.malfunction.checked) f.crit.checked = false; });
      f.crit.addEventListener("change", () => { if (f.crit.checked) f.malfunction.checked = false; });
    }
  });
}
