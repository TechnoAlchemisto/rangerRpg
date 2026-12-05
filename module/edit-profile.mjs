import { esc } from "./util.mjs";
import { getCatalog } from "./gear/catalog.mjs";
import { syncEquipped } from "./equip.mjs";

/**
 * "Edit profile": change an item's basic stats and tags. What can be edited depends on the kind of item.
 * Library values live in item.system.stats (a snapshot with the catalog's own field names), so edits go there.
 */
const SPEC = {
  weapon: { tags: "Tags", sections: ["Weapons and ammo"], stats: ["Standard Ammo", "Auto", "Capacity", "Accuracy", "Recoil", "Range", "Damage", "Penetration", "Condition", "Type"] },
  ammo: { tags: "Tags", sections: ["Weapons and ammo"], stats: ["Accuracy", "Recoil", "Range", "Damage", "Penetration"] },
  armor: { tags: "Effects & Tags", sections: ["Armor"], stats: ["Armor Rating", "Armor Health"] },
  shield: { tags: "Tags", sections: ["Shields"], stats: ["Shield Health"] },
  mt: { tags: null, stats: ["Effect"] },
  gear: { tags: null, stats: [] },
  vehicle: { tags: "tags", sections: ["Vehicle"], stats: [] }
};

export const specFor = type => SPEC[type] ?? SPEC.gear;

/** "Crit 18, Unreliable 2" -> ["Crit 18", "Unreliable 2"] (placeholders such as "-" are dropped). */
export const splitTags = text => String(text ?? "").split(/[,\n]/).map(s => s.trim()).filter(s => s && !/^-+$/.test(s));
export const joinTags = tags => tags.map(t => String(t).trim()).filter(Boolean).join(", ");

/** Move tag `i` up (-1) or down (+1). Returns a new array. */
export function moveTag(tags, i, dir) {
  const j = i + dir;
  if (i < 0 || i >= tags.length || j < 0 || j >= tags.length) return [...tags];
  const out = [...tags];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

const statKey = (stats, name) => Object.keys(stats ?? {}).find(k => k.toLowerCase() === name.toLowerCase()) ?? name;
const tagsKeyOf = (stats, name) => (name ? Object.keys(stats ?? {}).find(k => /tags/i.test(k)) ?? name : null);

/** What the dialog shows for an item: basics, the stat fields and the tags. */
export function profileOf(item) {
  const s = item.system, spec = specFor(item.type), stats = s.stats ?? {};
  const isAmmo = item.type === "ammo", isVehicle = item.type === "vehicle";
  const tagsKey = tagsKeyOf(stats, spec.tags);
  return {
    name: item.name,
    load: isAmmo ? s.perRound : s.load, loadLabel: isAmmo ? "Load per round" : "Load each",
    cost: s.cost, costLabel: isAmmo ? "Cost per round" : "Cost each",
    rarity: s.rarity ?? "",
    fields: isVehicle
      ? [{ key: "speed", label: "Speed", value: s.speed, number: true }, { key: "armorRating", label: "Armor Rating", value: s.armorRating, number: true }, { key: "weapons", label: "Attached weapons", value: s.weapons ?? "" }]
      : spec.stats.map(label => ({ key: statKey(stats, label), label, value: stats[statKey(stats, label)] ?? "" })),
    tagsKey: isVehicle ? "tags" : tagsKey, sections: spec.sections,
    tags: splitTags(isVehicle ? s.tags : tagsKey ? stats[tagsKey] : "")
  };
}

/** The item update that goes with the dialog's values. `v` = { name, load, cost, rarity, fields: {key: value}, tags: [] }. */
export function profileUpdate(item, v) {
  const s = item.system, spec = specFor(item.type);
  const isAmmo = item.type === "ammo", isVehicle = item.type === "vehicle";
  const n = (x, d = 0) => { const k = Number(x); return Number.isFinite(k) ? k : d; };
  const upd = { name: String(v.name || item.name).trim() || item.name, [isAmmo ? "system.perRound" : "system.load"]: Math.max(0, n(v.load)), "system.cost": Math.max(0, n(v.cost)) };
  upd["system.rarity"] = v.rarity === "" || v.rarity == null ? null : Math.max(0, Math.trunc(n(v.rarity)));
  if (isVehicle) {
    upd["system.speed"] = Math.max(0, Math.trunc(n(v.fields.speed)));
    upd["system.armorRating"] = Math.max(0, Math.trunc(n(v.fields.armorRating)));
    upd["system.weapons"] = String(v.fields.weapons ?? "");
    upd["system.tags"] = joinTags(v.tags);
    return upd;
  }
  const stats = { ...(s.stats ?? {}) };
  for (const [key, val] of Object.entries(v.fields)) stats[key] = String(val ?? "").trim();
  if (spec.tags) stats[tagsKeyOf(stats, spec.tags)] = joinTags(v.tags);
  upd["system.stats"] = stats;
  return upd;
}

/** A tag row in the dialog: the text, move up / down and remove. */
const tagRow = (t, effect = "") => `<li class="tag-row" draggable="false">
  <input type="text" class="tag-text" value="${esc(t)}" data-was="${esc(t)}" ${effect ? `data-tooltip="${esc(effect)}"` : ""} aria-label="Tag">
  <button type="button" class="icon" data-tag="up" aria-label="Move up" data-tooltip="Move up">↑</button>
  <button type="button" class="icon" data-tag="down" aria-label="Move down" data-tooltip="Move down">↓</button>
  <button type="button" class="icon" data-tag="remove" aria-label="Remove tag" data-tooltip="Remove tag">✕</button>
</li>`;

export function profileHtml(p, catalog) {
  const dl = catalog.tagNames(p.sections).map(n => `<option value="${esc(n)}">`).join("");
  return `<form class="edit-profile">
    <div class="fields two"><label>Name<input type="text" name="name" value="${esc(p.name)}"></label>
      <label>Rarity<input type="number" name="rarity" value="${esc(p.rarity)}" step="1" min="0"></label></div>
    <div class="fields two"><label>${p.loadLabel}<input type="number" name="load" value="${esc(p.load)}" step="any" min="0"></label>
      <label>${p.costLabel}<input type="number" name="cost" value="${esc(p.cost)}" step="any" min="0"></label></div>
    ${p.fields.length ? `<div class="fields three">${p.fields.map(f => `<label>${esc(f.label)}<input type="${f.number ? "number" : "text"}" name="f:${esc(f.key)}" value="${esc(f.value)}"></label>`).join("")}</div>` : ""}
    ${p.tagsKey ? `<fieldset class="tag-editor"><legend>Tags</legend>
      <ul class="tag-list">${p.tags.map(t => tagRow(t, catalog.tagEffect(t))).join("")}</ul>
      <div class="tag-add"><input type="text" list="ranger-tag-names" class="tag-new" placeholder="Add a tag, e.g. Crit 18"><button type="button" data-tag="add">Add tag</button></div>
      <datalist id="ranger-tag-names">${dl}</datalist>
      <p class="hint">Suggestions are the ${esc(p.sections?.join(" / ") ?? "")} tags from the rules; tags from other kinds of item can't be added. Edit a tag's text to change its number (Auto 3, Unreliable 2). Order is only for reading.</p></fieldset>` : ""}
  </form>`;
}

/** Wire the tag editor's buttons inside a dialog's form. */
export function wireTagEditor(root, allowed = () => true) {
  const list = root.querySelector(".tag-list");
  if (!list) return;
  root.querySelector(".tag-new")?.addEventListener("keydown", ev => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    root.querySelector('[data-tag="add"]').click();
  });
  root.addEventListener("change", ev => { // retyping an existing tag into one from another kind of item puts it back
    const t = ev.target.closest?.(".tag-text");
    if (!t) return;
    if (t.value.trim() && !allowed(t.value)) { globalThis.ui?.notifications?.warn(`"${t.value}" is not a tag for this kind of item.`); t.value = t.dataset.was ?? ""; }
    else t.dataset.was = t.value;
  });
  root.addEventListener("click", ev => {
    const b = ev.target.closest("[data-tag]");
    if (!b) return;
    ev.preventDefault();
    const row = b.closest(".tag-row"), kind = b.dataset.tag;
    if (kind === "remove") row.remove();
    else if (kind === "up") row.previousElementSibling && row.parentNode.insertBefore(row, row.previousElementSibling);
    else if (kind === "down") row.nextElementSibling && row.parentNode.insertBefore(row.nextElementSibling, row);
    else if (kind === "add") {
      const input = root.querySelector(".tag-new"), text = input.value.trim();
      if (!text) return;
      if (!allowed(text)) { input.classList.add("bad"); globalThis.ui?.notifications?.warn(`"${text}" is not a tag for this kind of item.`); return; }
      input.classList.remove("bad");
      const tpl = document.createElement("template");
      tpl.innerHTML = tagRow(text).trim();
      list.append(tpl.content.firstElementChild);
      input.value = "";
    }
  });
}

/** Read the dialog's form back into the values profileUpdate wants. */
export function readProfileForm(form) {
  const fields = {};
  for (const el of form.querySelectorAll('[name^="f:"]')) fields[el.name.slice(2)] = el.value;
  const tags = [...form.querySelectorAll(".tag-text")].map(i => i.value.trim()).filter(Boolean);
  // a tag typed in the box but not added yet still counts
  const pending = form.querySelector(".tag-new")?.value.trim();
  if (pending) tags.push(pending);
  const get = n => form.elements[n]?.value;
  return { name: get("name"), load: get("load"), cost: get("cost"), rarity: get("rarity"), fields, tags };
}

export async function editProfile(item) {
  const catalog = await getCatalog();
  const p = profileOf(item);
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: `Edit profile: ${item.name}` }, classes: ["ranger-roll", "ranger-edit-profile"], position: { width: 520 }, rejectClose: false,
    content: profileHtml(p, catalog),
    render: (event, dialog) => wireTagEditor(dialog.element.querySelector("form"), t => catalog.tagAllowed(t, p.sections)),
    buttons: [
      { action: "save", label: "Save", icon: "fa-solid fa-check", default: true, callback: (ev, button) => readProfileForm(button.form) },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!result) return false;
  await item.update(profileUpdate(item, result));
  if (item.system.equipped && item.actor) await syncEquipped(item.actor, item); // worn armor/shield: the sheet follows the new numbers
  return true;
}
