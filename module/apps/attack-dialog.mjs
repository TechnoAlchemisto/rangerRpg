import { computeModifiers, skillsFor, isTracked } from "../attack.mjs";
import { RANGER } from "../config.mjs";

const { DialogV2 } = foundry.applications.api;
const fmt = n => (n >= 0 ? `+${n}` : `${n}`);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MODE_LABEL = { ranged: "Ranged", melee: "Melee", thrown: "Thrown" };

function readOpts(form) {
  const f = form.elements, v = n => f[n]?.value, chk = n => !!f[n]?.checked;
  const distance = v("distance");
  return {
    mode: v("mode"), skill: v("skill"), attackType: v("attackType"),
    pulls: Math.trunc(Number(v("pulls"))) || 1, aim: v("aim"),
    evasion: Number(v("evasion")) || 0, distance: distance === "" || distance == null ? null : Number(distance),
    cover: v("cover"), visibility: v("visibility"), hands: v("hands"), stealth: v("stealth"), critChoice: v("critChoice"),
    inMelee: chk("inMelee"), moved: chk("moved"), targetArmed: chk("targetArmed"), outnumber: chk("outnumber"), extreme: chk("extreme"),
    overcharge: chk("overcharge"), bonus: Math.trunc(Number(v("bonus"))) || 0, toggle: v("toggle")
  };
}

/**
 * Ask how a weapon is being used. Resolves to the chosen options, or null if cancelled.
 * ctx: { actor: { weaponSkills, meleePen }, defaultEvasion, targetName, preset?: { title, hands, attackType } }
 * An NPC attack adds a target picker: ctx.extraHtml goes under the weapon's numbers, ctx.onRender(root) wires it up,
 * ctx.evasionFor(form) gives the Evasion to preview against, and ctx.collect(form) adds its answers to the result.
 */
/** Certifications that might help with this attack: a reminder with the text on hover (not applied automatically). */
export function certHintHtml(hints) {
  if (!hints?.length) return "";
  const chips = hints.map(h => `<span class="chip cert-hint${h.used ? " used" : ""}" data-tooltip="${esc([h.line, h.text].filter(Boolean).join(" - "))}">${esc(h.name)}${h.used ? " (used)" : ""}</span>`).join(" ");
  return `<p class="hint cert-hints" data-role="cert-hints">Certifications that may apply (not applied automatically; hover for text): ${chips}</p>`;
}

export async function promptAttack(info, ctx) {
  const tracked = (mode = info.modes[0]) => isTracked(info, mode);
  const skillOptions = mode => skillsFor(info, mode).map(k => `<option value="${k}">${esc(RANGER.weaponSkills[k]?.label ?? k)} (${fmt(ctx.actor.weaponSkills[k] ?? 0)})</option>`).join("");
  const stat = [["ACC", fmt(info.acc)], ["Range", info.range || "–"], ["Auto", info.auto], ["Recoil", info.recoil], ["Damage", info.damage ?? "–"], ["Pen", info.pen]]
    .map(([k, val]) => `<span><em>${k}</em> ${esc(val)}</span>`).join("");

  const content = `
  <div class="attack-prompt">
    <h3 class="weapon-title">${esc(info.name)}${ctx.preset?.label ? ` <small>${esc(ctx.preset.label)}</small>` : ""}</h3>
    <div class="wstats">${stat}${info.capMax != null ? `<span><em>Loaded</em> ${info.rounds} / ${info.capMax}</span>` : ""}</div>
    ${certHintHtml(ctx.certHints)}
    ${ctx.targetName ? `<p class="hint">Target: <strong>${esc(ctx.targetName)}</strong></p>` : ""}
    ${ctx.extraHtml ?? ""}
    ${info.modes.length > 1
      ? `<label data-for="multi-mode">Attack as
      <select name="mode">${info.modes.map(m => `<option value="${m}">${MODE_LABEL[m]}</option>`).join("")}</select>
    </label>`
      : `<input type="hidden" name="mode" value="${info.modes[0]}">`}
    <label ${ctx.evasionFor ? "hidden" : ""}>Skill <select name="skill"></select></label>

    <div class="seg" role="group" aria-label="Attack type">
      <button type="button" data-attack-type="quick">Quick attack</button>
      <button type="button" data-attack-type="full">Full attack</button>
    </div>
    <input type="hidden" name="attackType" value="quick">
    <p class="hint" data-role="slow" hidden>Slow weapons cannot make Quick attacks.</p>
    ${info.minDist ? `<p class="hint" data-role="mindist">Min. Distance ${info.minDist}: check by hand that the target is at least ${info.minDist} away. If it is closer, it does 1d6 damage, Pen 0.</p>` : ""}
    ${info.overcharge ? `<label class="check" data-role="overcharge" hidden><input type="checkbox" name="overcharge"> Overcharge: use 1 extra round, attack is Anti-Personnel (full attack only)</label>` : ""}

    <label data-role="shots">Shots <small data-role="shots-hint"></small>
      <span class="stepper"><button type="button" data-step="-1" data-target="pulls" aria-label="Fewer shots">−</button><input type="number" name="pulls" value="1" min="1"><button type="button" data-step="1" data-target="pulls" aria-label="More shots">+</button></span>
    </label>

    <div class="grid2">
      <label>Aim (Quick attack only)
        <select name="aim"><option value="none">Not aimed</option><option value="acc">Aimed: +2 accuracy</option><option value="dmg">Aimed: damage advantage</option></select>
      </label>
      <label ${ctx.evasionFor ? "hidden" : ""}>Target evasion <input type="number" name="evasion" value="${ctx.defaultEvasion}"></label>
      <label data-for="ranged thrown">Distance (spaces) <input type="number" name="distance" min="0" placeholder="optional"></label>
      <label>Cover <select name="cover"><option value="none">None</option><option value="soft">Soft cover (−3)</option><option value="hard">Hard cover (−6)</option></select></label>
      <label class="check moved-check" ${info.unwieldy ? "" : "hidden"}><input type="checkbox" name="moved"> Advanced or moved this turn (Unwieldy −${info.unwieldy})</label>
    </div>

    <details>
      <summary>More situational modifiers</summary>
      <div class="grid2">
        <label>Visibility <select name="visibility"><option value="normal">Normal</option><option value="low">Low light (disadvantage)</option><option value="dark">Pitch black (−10)</option></select></label>
        <label>Hands <select name="hands"><option value="normal">Normal</option><option value="onehand">One-handed, not a sidearm (−8, double recoil)</option><option value="dualauto">Two ranged sidearms, full auto (−4)</option><option value="offhand">Second melee weapon (−4)</option></select></label>
        <label>Stealth attack <select name="stealth"><option value="none">None</option><option value="adv">Advantage</option><option value="crit">Crit range +4</option><option value="adjacent">Adjacent: automatic hit and crit</option></select></label>
        <label>On a critical hit <select name="critChoice"><option value="double">Double damage</option><option value="armor">Ignore armor</option></select></label>
      </div>
      <label class="check" data-for="ranged"><input type="checkbox" name="inMelee"> Target is in melee (disadvantage)</label>
      <label class="check" data-for="melee"><input type="checkbox" name="targetArmed"> Target has a melee or CQB weapon ready (no advantage)</label>
      <label class="check" data-for="melee"><input type="checkbox" name="outnumber"> Outnumbering the target (extra advantage)</label>
      <label class="check" data-for="ranged thrown"><input type="checkbox" name="extreme"> Extreme range shot (GM approved, −10)</label>
    </details>

    <label>Other modifier
      <span class="stepper"><button type="button" data-step="-1" data-target="bonus" aria-label="Decrease modifier">−</button><input type="number" name="bonus" value="0" step="1"><button type="button" data-step="1" data-target="bonus" aria-label="Increase modifier">+</button></span>
    </label>
    <div class="adv-toggle" role="group" aria-label="Advantage or disadvantage">
      <button type="button" data-mode="dis" aria-pressed="false">Disadvantage</button>
      <button type="button" data-mode="adv" aria-pressed="false">Advantage</button>
    </div>
    <input type="hidden" name="toggle" value="">
    <p class="preview" data-role="preview"></p>
  </div>`;

  return DialogV2.wait({
    window: { title: ctx.preset?.title ?? `Attack: ${info.name}` },
    classes: ["ranger-roll", "ranger-attack"],
    position: { width: 470 },
    content, rejectClose: false,
    buttons: [
      { action: "roll", label: "Attack", icon: "fa-solid fa-crosshairs", default: true, callback: (ev, button) => ({ ...readOpts(button.form), ...(ctx.collect?.(button.form) ?? {}) }) },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element, form = root.querySelector("form"), f = form.elements;
      const rollBtn = root.querySelector("[data-action=roll]");
      const modeNow = () => f.mode.value;
      const set = (name, val) => { f[name].value = val; };

      const sync = () => {
        if (ctx.evasionFor) f.evasion.value = ctx.evasionFor(form); // an NPC attack previews against the first chosen target
        const mode = modeNow(), full = f.attackType.value === "full";
        // skills for this mode
        const keep = f.skill.value;
        const opts = skillOptions(mode);
        if (f.skill.dataset.mode !== mode) { f.skill.innerHTML = opts; f.skill.dataset.mode = mode; }
        else if (keep) f.skill.value = keep;
        // which fields apply to this mode
        form.querySelectorAll("[data-for]").forEach(el => { if (el.dataset.for !== "multi-mode") el.hidden = !el.dataset.for.split(" ").includes(mode); });
        // shots: only on full attacks of weapons that can fire more than once
        const pullsMax = tracked(mode) ? Math.max(0, Math.min(info.auto, Math.floor(info.rounds / info.multishot))) : info.auto;
        const showShots = full && info.auto > 1;
        root.querySelector("[data-role=shots]").hidden = !showShots;
        f.pulls.max = Math.max(1, pullsMax);
        const justSwitched = form.dataset.lastType !== f.attackType.value;
        form.dataset.lastType = f.attackType.value;
        if (!showShots) f.pulls.value = 1;
        else if (justSwitched) f.pulls.value = Math.max(1, pullsMax); // a Full attack defaults to the weapon's Auto value
        else f.pulls.value = Math.min(Math.max(1, Number(f.pulls.value) || 1), Math.max(1, pullsMax));
        root.querySelector("[data-role=shots-hint]").textContent = `(up to Auto ${info.auto}${tracked(mode) ? `, ${info.rounds} loaded` : ""})`;
        // Overcharge is a full attack option
        const oc = root.querySelector("[data-role=overcharge]");
        if (oc) { oc.hidden = !full; if (!full) f.overcharge.checked = false; }
        // aim only helps quick attacks
        f.aim.disabled = full;
        if (full) f.aim.value = "none";
        root.querySelectorAll("[data-attack-type]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.attackType === f.attackType.value)));
        // preview
        const o = readOpts(form);
        const mods = computeModifiers(info, ctx.actor, o);
        const enough = !tracked(mode) || info.rounds >= mods.ammoSpent;
        let text;
        if (mods.autoMiss) text = `Automatic miss: ${mods.autoMiss}.`;
        else text = `1d20 ${fmt(mods.flat)} vs evasion ${mods.evasion}${mods.mode === "adv" ? ", advantage" : mods.mode === "dis" ? ", disadvantage" : ""}. ` +
          `(${mods.parts.map(p => `${p.label} ${fmt(p.value)}`).join(", ")})`;
        if (mods.ammoSpent) text += ` Uses ${mods.ammoSpent} round${mods.ammoSpent === 1 ? "" : "s"}.`;
        if (!enough) text += " Not enough rounds loaded.";
        root.querySelector("[data-role=preview]").textContent = text;
        root.querySelector("[data-role=preview]").classList.toggle("bad", !enough);
        rollBtn.disabled = !enough;
      };

      if (info.slow) { set("attackType", "full"); root.querySelector("[data-attack-type=quick]").disabled = true; root.querySelector("[data-role=slow]").hidden = false; }
      root.querySelectorAll("[data-attack-type]").forEach(b => b.addEventListener("click", () => { if (!b.disabled) { set("attackType", b.dataset.attackType); sync(); } }));
      root.querySelectorAll("[data-step]").forEach(b => b.addEventListener("click", () => {
        const input = f[b.dataset.target];
        input.value = (Math.trunc(Number(input.value)) || 0) + Number(b.dataset.step);
        sync();
      }));
      const toggles = root.querySelectorAll("[data-mode]");
      toggles.forEach(b => b.addEventListener("click", () => {
        set("toggle", f.toggle.value === b.dataset.mode ? "" : b.dataset.mode);
        toggles.forEach(x => x.setAttribute("aria-pressed", String(x.dataset.mode === f.toggle.value)));
        sync();
      }));
      if (ctx.preset) {
        if (ctx.preset.hands) f.hands.value = ctx.preset.hands;
        if (ctx.preset.attackType) set("attackType", ctx.preset.attackType);
        // the second dual wield attack starts from what was entered for the first (the situation is the same)
        const prev = ctx.preset.inherit;
        if (prev) {
          for (const k of ["evasion", "distance", "cover", "visibility", "stealth", "critChoice", "bonus"]) if (prev[k] != null && f[k]) f[k].value = prev[k];
          for (const k of ["inMelee", "moved", "targetArmed", "outnumber", "extreme"]) if (f[k]) f[k].checked = !!prev[k];
          if (prev.free && f.free) f.free.checked = true;
          if (prev.toggle) { set("toggle", prev.toggle); toggles.forEach(x => x.setAttribute("aria-pressed", String(x.dataset.mode === f.toggle.value))); }
        }
        root.querySelector("details").open = true; // so the hands setting is in view
      }
      form.addEventListener("input", sync);
      form.addEventListener("change", sync);
      ctx.onRender?.(root, form, sync);
      sync();
    }
  });
}
