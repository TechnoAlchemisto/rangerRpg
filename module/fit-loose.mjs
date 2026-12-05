import { getCatalog } from "./gear/catalog.mjs";
import { fitList, toNum } from "./attachments.mjs";
import { groupOfItem } from "./shop.mjs";
import { esc } from "./util.mjs";


/** The catalog row for a loose attachment, or one made from the item's own stats. */
async function catalogRow(gear) {
  const found = gear.system.ref ? (await getCatalog()).findItem(gear.system.ref) : null;
  return found ?? { id: gear.system.ref || `loose:${gear.id}`, name: gear.name, section: "", fields: { ...(gear.system.stats ?? {}) } };
}

/** Every weapon on the sheet (one per weapon, not per fire mode) with whether this attachment fits it. */
export async function compatibleWeapons(actor, gear) {
  const row = await catalogRow(gear);
  return actor.items.filter(i => i.type === "weapon" && !(i.system.profile?.index > 0)).map(w => {
    const stats = w.system.stats ?? {}, list = w.system.attachments ?? [];
    const base = { load: w.system.load, rarity: w.system.rarity ?? toNum(stats.Rarity), tableKey: w.system.tableKey };
    const [f] = fitList([row], stats, base, list);
    return { weapon: w, ok: f.ok, already: f.already, issues: f.issues };
  });
}

/** Fit a loose attachment to a weapon the player picks from the compatible ones. Returns true if fitted. */
export async function fitLooseAttachment(actor, gear) {
  const options = await compatibleWeapons(actor, gear);
  const ok = options.filter(o => o.ok);
  if (!options.length) return ui.notifications.warn("You have no weapons to fit it to.") && false;
  if (!ok.length) {
    const why = [...new Set(options.flatMap(o => o.already ? ["already fitted"] : o.issues.filter(i => i.level === "bad").map(i => i.text)))].slice(0, 3).join("; ");
    return ui.notifications.warn(`None of your weapons can take ${gear.name}${why ? ` (${why})` : ""}.`) && false;
  }
  const id = await foundry.applications.api.DialogV2.wait({
    window: { title: `Fit ${gear.name}` }, classes: ["ranger-roll"], position: { width: 460 }, rejectClose: false,
    content: `<div class="roll-form fit-loose">
      ${options.map((o, i) => `<label class="check ${o.ok ? "" : "off"}"><input type="radio" name="weapon" value="${esc(o.weapon.id)}" ${o.ok ? "" : "disabled"} ${o === ok[0] ? "checked" : ""}>
        ${esc(o.weapon.name)}${o.ok ? "" : ` <span class="hint">${o.already ? "already has it" : esc(o.issues.filter(x => x.level === "bad").map(x => x.text).join("; ") || "won't fit")}</span>`}
        ${o.ok && o.issues.length ? `<span class="hint">${esc(o.issues.map(x => x.text).join("; "))}</span>` : ""}</label>`).join("")}
      <p class="hint">Only weapons that can take it can be picked.</p></div>`,
    buttons: [
      { action: "fit", label: "Fit", icon: "fa-solid fa-wrench", default: true, callback: (ev, b) => b.form.querySelector("input[name=weapon]:checked")?.value ?? null },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!id) return false;
  const target = ok.find(o => o.weapon.id === id)?.weapon;
  if (!target) return false;
  const row = await catalogRow(gear);
  const group = groupOfItem(actor, target);
  const list = [...(target.system.attachments ?? []), { uid: foundry.utils.randomID(), ref: row.id, name: gear.name, section: row.section ?? "", stats: { ...row.fields } }];
  await actor.updateEmbeddedDocuments("Item", group.map(i => ({ _id: i.id, "system.attachments": list })));
  if ((gear.system.qty ?? 1) > 1) await gear.update({ "system.qty": gear.system.qty - 1 });
  else await actor.deleteEmbeddedDocuments("Item", [gear.id]);
  ui.notifications.info(`Fitted ${gear.name} to ${target.name}.`);
  return true;
}
