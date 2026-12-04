import { esc } from "../util.mjs";

const pool = (v, m) => (m ? `${v} / ${m}` : `${v}`);

/**
 * The Take Damage prompt: hits, damage per hit, penetration, then the common tags.
 * `preview(answers)` returns the engine's result so the dialog can show what the hit would do before it is applied.
 * Resolves to the answers, or null if cancelled.
 */
export async function promptTakeDamage({ name, current, preview }) {
  const { DialogV2 } = foundry.applications.api;
  const num = (n, label, value, extra = "") => `<label>${label}<input type="number" name="${n}" step="1" value="${value}" ${extra}></label>`;
  const check = (n, label, hint) => `<label class="check"><input type="checkbox" name="${n}"> <span>${label}${hint ? ` <small>${hint}</small>` : ""}</span></label>`;
  const content = `
  <div class="resolve-prompt take-prompt">
    <p class="line"><strong>${esc(name)}</strong> now: Shield ${pool(current.shield.value, current.shield.max)} · Armor ${pool(current.armor.value, current.armor.max)} (rating ${current.armor.rating}${current.armor.resist ? `, resist ${current.armor.resist}` : ""}) · HP ${pool(current.hp.value, current.hp.max)}</p>
    <div class="cols three">
      ${num("hits", "Hits", 1, 'min="1"')}
      ${num("damage", "Damage (each hit)", "", 'min="0" placeholder="0" autofocus')}
      ${num("pen", "Penetration", 0, 'min="0"')}
    </div>
    <fieldset><legend>Tags</legend>
      <div class="tag-grid">
        ${check("antiPersonnel", "Anti-Personnel", "double damage to HP")}
        ${check("antiArmor", "Anti-Armor", "double damage to armor")}
        ${check("disrupting", "Disrupting", "double damage to shield")}
        ${check("flame", "Flame", "ignores armor, not shields")}
        ${check("melee", "Melee", "ignores shields")}
        ${check("explosive", "Explosive", "full damage to HP and armor")}
      </div>
      <div class="cols">
        ${num("rupture", "Rupture", 0, 'min="0"')}
        <label class="check" data-role="agility" hidden><input type="checkbox" name="agilityPassed"> <span>Passed the Agility check (DC 12) <small>half damage</small></span></label>
      </div>
    </fieldset>
    <p class="preview" data-role="preview"></p>
  </div>`;

  const read = form => {
    const f = form.elements;
    return {
      hits: f.hits.value, damage: f.damage.value, pen: f.pen.value, rupture: f.rupture.value,
      antiPersonnel: f.antiPersonnel.checked, antiArmor: f.antiArmor.checked, disrupting: f.disrupting.checked,
      flame: f.flame.checked, melee: f.melee.checked, explosive: f.explosive.checked, agilityPassed: f.explosive.checked && f.agilityPassed.checked
    };
  };

  return DialogV2.wait({
    window: { title: `Take damage: ${name}` },
    classes: ["ranger-roll", "ranger-resolve", "ranger-take"],
    position: { width: 480 },
    content, rejectClose: false,
    buttons: [
      { action: "apply", label: "Apply damage", icon: "fa-solid fa-heart-crack", default: true, callback: (ev, button) => read(button.form) },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element, form = root.querySelector("form"), f = form.elements;
      const out = root.querySelector("[data-role=preview]"), agility = root.querySelector("[data-role=agility]"), apply = root.querySelector("[data-action=apply]");
      const sync = () => {
        agility.hidden = !f.explosive.checked;
        const o = read(form);
        const dmg = Number(o.damage) > 0;
        if (apply) apply.disabled = !dmg;
        if (!dmg) { out.textContent = "Enter the damage of each hit to see what it will do."; return; }
        const r = preview(o), c = r.creature;
        out.innerHTML = `Result: Shield <strong>${current.shield.value} → ${c.shield.value}</strong> · Armor <strong>${current.armor.value} → ${c.armor.value}</strong> · HP <strong>${current.hp.value} → ${c.hp.value}</strong>${r.halved ? " (half damage)" : ""}`;
      };
      form.addEventListener("input", sync);
      form.addEventListener("change", sync);
      sync();
    }
  });
}
