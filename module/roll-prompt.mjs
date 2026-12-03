const { DialogV2 } = foundry.applications.api;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => (n >= 0 ? `+${n}` : `${n}`);

/**
 * Ask for a roll modifier and advantage/disadvantage in a single dialog.
 * Resolves to { bonus, mode } where mode is "normal" | "adv" | "dis", or null if cancelled.
 */
export async function promptRoll({ title, base = 0, parts = [], hint = "", mode = "normal" }) {
  const detail = parts.length > 1 ? ` <span class="parts">(${parts.map(p => `${esc(p.label)} ${fmt(p.value)}`).join(", ")})</span>` : "";
  const content = `
    <div class="roll-prompt">
      <p class="base">Base score <strong>${fmt(base)}</strong>${detail}</p>
      ${hint ? `<p class="hint">${esc(hint)}</p>` : ""}
      <label>Modifier
        <span class="stepper">
          <button type="button" data-step="-1" aria-label="Decrease modifier">−</button>
          <input type="number" name="bonus" value="0" step="1" autofocus>
          <button type="button" data-step="1" aria-label="Increase modifier">+</button>
        </span>
      </label>
      <div class="adv-toggle" role="group" aria-label="Advantage or disadvantage">
        <button type="button" data-mode="dis" aria-pressed="false">Disadvantage</button>
        <button type="button" data-mode="adv" aria-pressed="false">Advantage</button>
      </div>
      <input type="hidden" name="mode" value="normal">
    </div>`;

  return DialogV2.wait({
    window: { title },
    classes: ["ranger-roll"],
    position: { width: 380 },
    content,
    rejectClose: false,
    buttons: [
      {
        action: "roll", label: "Roll", icon: "fa-solid fa-dice", default: true,
        callback: (event, button) => {
          const f = button.form.elements;
          return { bonus: Math.trunc(Number(f.bonus.value)) || 0, mode: f.mode.value };
        }
      },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element;
      const input = root.querySelector("[name=bonus]");
      const modeInput = root.querySelector("[name=mode]");
      const toggles = root.querySelectorAll("[data-mode]");
      const setMode = m => {
        modeInput.value = m;
        toggles.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
      };
      setMode(mode);
      root.querySelectorAll("[data-step]").forEach(b =>
        b.addEventListener("click", () => { input.value = (Math.trunc(Number(input.value)) || 0) + Number(b.dataset.step); })
      );
      // Clicking the active toggle again turns it off.
      toggles.forEach(b => b.addEventListener("click", () => setMode(modeInput.value === b.dataset.mode ? "normal" : b.dataset.mode)));
      input.select();
    }
  });
}
