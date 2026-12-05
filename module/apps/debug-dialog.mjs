const { DialogV2 } = foundry.applications.api;

/** The debug switches. Resolves to the new settings, or null if cancelled. */
export function promptDebug(current) {
  const box = (name, label, hint) => `<label class="check"><input type="checkbox" name="${name}" ${current[name] ? "checked" : ""}> <span><strong>${label}</strong><br><small>${hint}</small></span></label>`;
  return DialogV2.wait({
    window: { title: "Debug settings" },
    classes: ["ranger-roll", "ranger-debug"],
    position: { width: 440 },
    content: `<div class="debug-prompt">
      ${box("malfunction", "Next attack malfunctions", "The next attack's natural d20 is a 1, then this switches itself off.")}
      ${box("crit", "Next attack crits", "The next attack's natural d20 is a 20, then this switches itself off.")}
      ${box("ignoreDualLimit", "Ignore dual wielding limits", "Any number of weapons can be marked as dual wielded, and a Dual Wield Attack rolls all of them.")}
    </div>`,
    rejectClose: false,
    buttons: [
      { action: "save", label: "Save", icon: "fa-solid fa-check", default: true,
        callback: (ev, button) => {
          const f = button.form.elements;
          return { malfunction: f.malfunction.checked && !f.crit.checked, crit: f.crit.checked, ignoreDualLimit: f.ignoreDualLimit.checked };
        } },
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
