import { esc } from "../util.mjs";

const { DialogV2 } = foundry.applications.api;

const val = v => (v === 0 || v ? v : "");
const summary = c => `${c.name}: Shield ${c.shield.value}, Armor ${c.armor.value}, HP ${c.hp.value}`;

/**
 * Ask the GM which creature takes the hits and what its defenses are. Blank number fields count as 0.
 * hits: [{ n, damage, pen, appliedTo }], creatures: undefeated creatures, onDefeat(id): marks one defeated,
 * npcs: [{ uuid, label }] enemies on the scene, otherNpcs: the world's other enemy and vehicle actors. Picking one puts the damage on its own sheet and ignores the fields below.
 * Resolves to the field values, or null if cancelled.
 */
export async function promptResolve({ title, weaponName, hits, creatures, defaultName, onDefeat, npcs = [], otherNpcs = [] }) {
  const options = creatures.map(c => `<option value="${esc(c.id)}">${esc(summary(c))}</option>`).join("");
  const shotsBlock = hits.length > 1 ? `
    <fieldset class="shots"><legend>Shots to apply</legend>
      ${hits.map(h => `<label class="check"><input type="checkbox" name="shot" value="${h.n}" ${h.appliedTo ? "" : "checked"}>
        Shot ${h.n}: ${h.damage} damage, Pen ${h.pen}${h.appliedTo ? ` <em>(already applied to ${esc(h.appliedTo)})</em>` : ""}</label>`).join("")}
    </fieldset>` : `<input type="hidden" name="shot" value="${hits[0].n}">`;

  const num = (name, label, extra = "") => `<label>${label}<input type="number" name="${name}" step="1" placeholder="0" ${extra}></label>`;
  const content = `
  <div class="resolve-prompt">
    <p class="line"><strong>${hits.length} hit${hits.length === 1 ? "" : "s"}</strong> from ${esc(weaponName)}. Only you will see the results.</p>
    ${shotsBlock}
    <label>Creature
      <span class="row">
        <select name="creature"><option value="">New creature</option>${npcs.length ? `<optgroup label="Enemies in this scene">${npcs.map(n => `<option value="npc:${esc(n.uuid)}">${esc(n.label)}</option>`).join("")}</optgroup>` : ""}${otherNpcs.length ? `<optgroup label="Enemies not in this scene">${otherNpcs.map(n => `<option value="npc:${esc(n.uuid)}">${esc(n.label)}</option>`).join("")}</optgroup>` : ""}${creatures.length ? `<optgroup label="Non-actor creatures">${options}</optgroup>` : ""}</select>
        <button type="button" data-defeat hidden>Mark defeated</button>
      </span>
    </label>
    <p class="hint" data-creaturenote data-tooltip="Quick trackers kept in the world for something with no actor: pick New creature and fill in its defenses below, and it is saved so you can hit it again later. It has no sheet.">Enemies are actors with sheets. <b>New creature</b> and the <b>Non-actor creatures</b> list are quick trackers with no sheet: you type in their defenses here.</p>
    <p class="hint" data-npcnote hidden>The damage is worked out from this enemy's own sheet (its shield, armor and HP as they are now) and put on it.</p>
    <div data-manual>
    <label>Name (optional)<input type="text" name="name" placeholder="${esc(defaultName)}"></label>

    <fieldset><legend>Shield</legend>
      <div class="cols">${num("shield", "Amount", 'min="0"')}
        <label class="check"><input type="checkbox" name="advShield"> Advanced</label></div>
      <div class="cols adv" data-adv="shield" hidden><div class="cols two">${num("mitigation", "Mitigation (reduces each hit)", 'min="0"')}${num("shieldAblative", "Ablative uses", 'min="0"')}</div></div>
    </fieldset>

    <fieldset><legend>Armor</legend>
      <div class="cols three">${num("armor", "Amount", 'min="0"')}${num("rating", "Armor Rating", 'min="0"')}${num("resist", "Resist", 'min="0"')}</div>
      <div class="cols two">${num("deflect", "Deflect (ignore small hits)", 'min="0"')}${num("ablative", "Ablative uses", 'min="0"')}</div>
      <label class="check" data-tooltip="Suit armor: flame and explosives don't bypass it unless they penetrate, and melee Pen gets no Body bonus."><input type="checkbox" name="suit"> Suit armor</label>
    </fieldset>

    <fieldset><legend>HP</legend>
      <div class="cols">${num("hp", "Amount")}
        <label class="check"><input type="checkbox" name="advHp"> Advanced</label></div>
      <div class="cols adv" data-adv="hp" hidden>${num("hpResist", "Resist (reduces each hit)", 'min="0"')}</div>
    </fieldset>
    </div>
  </div>`;

  return DialogV2.wait({
    window: { title },
    classes: ["ranger-roll", "ranger-resolve"],
    position: { width: 460 },
    content, rejectClose: false,
    buttons: [
      {
        action: "resolve", label: "Resolve", icon: "fa-solid fa-skull-crossbones", default: true,
        callback: (ev, button) => {
          const f = button.form.elements;
          const shots = [...button.form.querySelectorAll("[name=shot]")].filter(e => e.type === "hidden" || e.checked).map(e => Number(e.value));
          return {
            creatureId: f.creature.value && !f.creature.value.startsWith("npc:") ? f.creature.value : null, npcUuid: f.creature.value.startsWith("npc:") ? f.creature.value.slice(4) : null, name: f.name.value,
            shield: f.shield.value, mitigation: f.advShield.checked ? f.mitigation.value : "", shieldAblative: f.advShield.checked ? f.shieldAblative.value : "",
            armor: f.armor.value, rating: f.rating.value, resist: f.resist.value, deflect: f.deflect.value, ablative: f.ablative.value, suit: f.suit.checked,
            hp: f.hp.value, hpResist: f.advHp.checked ? f.hpResist.value : "",
            shots
          };
        }
      },
      { action: "cancel", label: "Cancel", callback: () => null }
    ],
    render: (event, dialog) => {
      const root = dialog.element, form = root.querySelector("form"), f = form.elements;
      const list = [...creatures];
      const defeatBtn = form.querySelector("[data-defeat]");
      const resolveBtn = root.querySelector("[data-action=resolve]");

      const showAdv = () => {
        form.querySelector("[data-adv=shield]").hidden = !f.advShield.checked;
        form.querySelector("[data-adv=hp]").hidden = !f.advHp.checked;
      };
      const fill = c => {
        f.name.value = c?.name ?? "";
        f.shield.value = val(c?.shield.value); f.mitigation.value = val(c?.shield.mitigation); f.shieldAblative.value = val(c?.shield.ablative?.value);
        f.armor.value = val(c?.armor.value); f.rating.value = val(c?.armor.rating); f.resist.value = val(c?.armor.resist); f.deflect.value = val(c?.armor.deflect); f.ablative.value = val(c?.armor.ablative?.value); f.suit.checked = !!c?.armor.suit;
        f.hp.value = val(c?.hp.value); f.hpResist.value = val(c?.hp.resist);
        f.advShield.checked = !!(c?.shield.mitigation || c?.shield.ablative?.value);
        f.advHp.checked = !!c?.hp.resist;
        defeatBtn.hidden = !c;
        showAdv();
      };
      const checkShots = () => {
        const boxes = form.querySelectorAll("[name=shot]");
        if (resolveBtn && boxes.length) resolveBtn.disabled = ![...boxes].some(b => b.type === "hidden" || b.checked);
      };

      const pick = () => {
        const npc = f.creature.value.startsWith("npc:");
        form.querySelector("[data-manual]").hidden = npc;
        form.querySelector("[data-npcnote]").hidden = !npc;
        form.querySelector("[data-creaturenote]").hidden = npc;
        if (npc) defeatBtn.hidden = true; else fill(list.find(c => c.id === f.creature.value));
      };
      f.creature.addEventListener("change", pick);
      f.advShield.addEventListener("change", showAdv);
      f.advHp.addEventListener("change", showAdv);
      form.querySelectorAll("[name=shot]").forEach(b => b.addEventListener("change", checkShots));
      defeatBtn.addEventListener("click", async () => {
        const id = f.creature.value;
        if (!id) return;
        await onDefeat(id);
        const opt = [...f.creature.options].find(o => o.value === id);
        opt?.remove();
        list.splice(list.findIndex(c => c.id === id), 1);
        f.creature.value = "";
        fill(null);
      });
      fill(null);
      checkShots();
    }
  });
}
