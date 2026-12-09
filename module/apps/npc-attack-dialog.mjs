import { esc } from "../util.mjs";
import { isTracked } from "../attack.mjs";

const { DialogV2 } = foundry.applications.api;

/**
 * The short attack window for monsters and other NPCs with set attacks: who is attacked, how many shots, an Other modifier,
 * advantage or disadvantage. Resolves to the same options the full weapon window gives (a quick attack, or a full attack
 * for several shots), or null if cancelled. Humanoids use `promptAttack` instead.
 * ctx: the target picker's pieces (extraHtml, onRender, evasionFor, collect) and `defaultEvasion`.
 */
export async function promptSimpleAttack(info, ctx) {
  const stat = [["Hit", info.acc >= 0 ? `+${info.acc}` : info.acc], ["Damage", info.damage], ["Pen", info.pen], ["Auto", info.auto], ["Range", info.range || "–"]]
    .map(([k, v]) => `<span><em>${k}</em> ${esc(v)}</span>`).join("");
  const mode = info.modes[0];
  const content = `<div class="attack-prompt">
    <p class="wstats">${stat}</p>
    ${ctx.extraHtml ?? ""}
    <div class="grid2">
      ${info.auto > 1 ? `<label>Shots (up to Auto ${info.auto}) <input type="number" name="pulls" value="1" min="1" max="${info.auto}"></label>` : `<input type="hidden" name="pulls" value="1">`}
      <label>Other modifier <input type="number" name="bonus" value="0" step="1"></label>
    </div>
    <label>Roll <select name="toggle"><option value="">Normal</option><option value="adv">Advantage</option><option value="dis">Disadvantage</option></select></label>
    <input type="hidden" name="evasion" value="${ctx.defaultEvasion}">
    <p class="preview" data-role="preview"></p>
  </div>`;
  return DialogV2.wait({
    window: { title: `Attack: ${info.name}` },
    classes: ["ranger-roll", "ranger-attack"],
    position: { width: 440 },
    content, rejectClose: false,
    buttons: [
      {
        action: "roll", label: "Attack", icon: "fa-solid fa-crosshairs", default: true,
        callback: (ev, button) => {
          const f = button.form.elements, pulls = Math.max(1, Math.min(info.auto, Math.trunc(Number(f.pulls.value)) || 1));
          return {
            mode, skill: undefined, attackType: pulls > 1 ? "full" : "quick", pulls, aim: "none", evasion: Number(f.evasion.value) || 10, distance: null,
            cover: "none", visibility: "normal", hands: "normal", stealth: "none", critChoice: "double",
            inMelee: false, moved: false, targetArmed: false, outnumber: false, extreme: false, overcharge: false,
            bonus: Math.trunc(Number(f.bonus.value)) || 0, toggle: f.toggle.value, ...(ctx.collect?.(button.form) ?? {})
          };
        }
      },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element, form = root.querySelector("form"), f = form.elements;
      const sync = () => {
        if (ctx.evasionFor) f.evasion.value = ctx.evasionFor(form);
        const n = Math.max(1, Math.min(info.auto, Math.trunc(Number(f.pulls.value)) || 1)), b = Math.trunc(Number(f.bonus.value)) || 0;
        const roll = info.acc + b, tog = f.toggle.value === "adv" ? " with advantage" : f.toggle.value === "dis" ? " with disadvantage" : "";
        root.querySelector("[data-role=preview]").textContent = `1d20 ${roll >= 0 ? "+" : ""}${roll} vs evasion ${f.evasion.value}${tog}.${isTracked(info, mode) ? ` Uses ${n} round${n === 1 ? "" : "s"}.` : ""}`;
        dialog.setPosition?.({ height: "auto" });
      };
      form.addEventListener("input", sync);
      form.addEventListener("change", sync);
      ctx.onRender?.(root, form, sync);
      sync();
    }
  });
}
