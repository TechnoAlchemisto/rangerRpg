import { applyEntries, groupOf, makeEntry, marketPrice, money, planPayment, purchaseEntry, refundable, round2 } from "./ledger.mjs";
import { weaponInfo } from "./gear/weapon.mjs";
import { unequipForDelete } from "./equip.mjs";
import { esc } from "./util.mjs";
import { profileGroup } from "./gear/profiles.mjs";
import { attachmentCost, attachmentLoad, attachmentRarity, toNum } from "./attachments.mjs";

const Dlg = () => foundry.applications.api.DialogV2;
const asNum = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Post one ledger entry: the balance and the ledger change together. */
export async function postEntry(actor, entry) {
  await actor.update({ "system.cash": applyEntries(actor.system.cash, [entry]), "system.ledger": [...(actor.system.ledger ?? []), entry] });
  return entry;
}

/* ---------- the Cash button ---------- */

export async function adjustCash(actor) {
  const cash = actor.system.cash;
  const r = await Dlg().wait({
    window: { title: "Cash" }, classes: ["ranger-roll"], position: { width: 380 }, rejectClose: false,
    content: `<div class="roll-form">
      <p>You have <strong>${money(cash)}</strong>.</p>
      <label>What happened <select name="dir"><option value="add">Add money</option><option value="deduct">Deduct money</option></select></label>
      <label>Amount $<input type="number" name="amount" min="0" step="any" autofocus></label>
      <label>Note <input type="text" name="note" placeholder="What is it for? e.g. Job pay, repairs"></label>
    </div>`,
    buttons: [
      { action: "ok", label: "Apply", default: true, callback: (ev, b) => { const f = b.form.elements; return { dir: f.dir.value, amount: asNum(f.amount.value), note: f.note.value }; } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!r) return false;
  if (!(r.amount > 0)) return ui.notifications.warn("Enter an amount above 0.") && false;
  if (r.dir === "deduct" && r.amount > cash + 1e-9) return ui.notifications.warn(`You only have ${money(cash)}.`) && false;
  await postEntry(actor, makeEntry({ amount: r.dir === "deduct" ? -r.amount : r.amount, kind: "adjust", label: r.note || (r.dir === "deduct" ? "Cash deducted" : "Cash added"), note: "", group: "Other" }));
  return true;
}

/* ---------- buying ---------- */

/**
 * Ask for the quantity (if the thing comes in numbers) and the price. `fixed` (shift-click) skips asking for the price.
 * Returns { qty, price } or null.
 */
export async function promptPurchase({ name, unit, qty = null, fixed = false, cash }) {
  const q0 = qty?.initial ?? 1;
  return Dlg().wait({
    window: { title: `Buy: ${name}` }, classes: ["ranger-roll"], position: { width: 400 }, rejectClose: false,
    content: `<div class="roll-form buy-form">
      ${qty ? `<label>${esc(qty.label)}<input type="number" name="qty" value="${q0}" min="${qty.min ?? 1}" step="1" autofocus></label>` : ""}
      <label>Price $<input type="number" name="price" value="${round2(unit * q0)}" min="0" step="any" ${fixed ? "readonly" : ""} ${qty ? "" : "autofocus"}></label>
      <p class="hint">${fixed ? "Bought at the listed price." : "Standard price filled in. Change it if the item is marked up or on sale."} You have ${money(cash)}.</p>
    </div>`,
    render: (event, dialog) => {
      const f = dialog.element.querySelector("form"), qtyEl = f.elements.qty, price = f.elements.price;
      let edited = false;
      price.addEventListener("input", () => { edited = true; });
      qtyEl?.addEventListener("input", () => { if (!edited || fixed) price.value = round2(unit * Math.max(0, asNum(qtyEl.value))); });
    },
    buttons: [
      { action: "buy", label: "Buy", icon: "fa-solid fa-coins", default: true, callback: (ev, b) => { const f = b.form.elements; return { qty: f.qty ? Math.max(qty.min ?? 1, Math.trunc(asNum(f.qty.value))) : 1, price: Math.max(0, round2(f.price.value)) }; } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
}

/** Not enough cash: buy for free, or empty the purse and buy. Returns "free" | "zero" | null. */
async function promptShort(name, plan) {
  return Dlg().wait({
    window: { title: "Not enough cash" }, classes: ["ranger-roll"], position: { width: 420 }, rejectClose: false,
    content: `<div class="roll-form"><p><strong>${esc(name)}</strong> costs ${money(plan.price)} and you have ${money(plan.cash)} (${money(plan.short)} short).</p>
      <p class="hint">Either choice is written in your ledger.</p></div>`,
    buttons: [
      { action: "zero", label: "Set cash to $0 and buy", icon: "fa-solid fa-wallet", callback: () => "zero" },
      { action: "free", label: "Buy for free", icon: "fa-solid fa-gift", callback: () => "free" },
      { action: "cancel", label: "Cancel", default: true, callback: () => null }
    ]
  });
}

/**
 * Buy something. `build({ qty, paid })` creates the items (give each `system.paid = paid`).
 * `unit` is the standard price each; `qty` ({label, initial, min}) lets the buyer choose how many; `shift` buys at the listed price.
 * Returns true if it was bought.
 */
export async function purchase(actor, { name, group, unit, qty = null, shift = false, note = "", build }) {
  const cash = actor.system.cash;
  let n = qty?.initial ?? 1, price = round2(unit * n);
  if (!shift || qty) {
    const r = await promptPurchase({ name, unit, qty, fixed: shift, cash });
    if (!r) return false;
    n = r.qty; price = r.price;
  }
  const plan = planPayment(cash, price);
  let how = "pay";
  if (!plan.ok) {
    how = await promptShort(name, plan);
    if (!how) return false;
  }
  const spent = how === "free" ? 0 : how === "zero" ? plan.cash : plan.price;
  const label = `${name}${n > 1 ? ` ×${n}` : ""}`;
  await build({ qty: n, paid: { amount: spent, t: Date.now() }, price: spent });
  await postEntry(actor, purchaseEntry({ label, group, price, cash, how, note }));
  ui.notifications.info(how === "free" ? `${label}: bought for free.` : `Bought ${label} for ${money(spent)}.`);
  return true;
}

/* ---------- selling ---------- */

/** How many of this item there are, and which field says so (null when it is always one). */
export function quantityOf(item) {
  const s = item.system;
  if (item.type === "ammo") return { field: "system.current", n: s.current ?? 0, label: "Rounds to sell" };
  if (item.type === "gear" || item.type === "mt") return { field: "system.qty", n: s.qty ?? 1, label: "How many to sell" };
  if (item.type === "weapon" && weaponInfo(item).grenade) return { field: "system.qty", n: s.qty ?? 1, label: "How many to sell" };
  return { field: null, n: 1, label: "" };
}

/** Every item that goes when this one does (all fire modes of a weapon). */
export const groupOfItem = (actor, item) => {
  const g = item.system.profile?.group;
  return g ? actor.items.filter(i => i.system.profile?.group === g) : [item];
};

/** The weapon's rarity, which sets what its attachments cost. */
const weaponRarity = w => w.system.rarity ?? toNum(w.system.stats?.Rarity);
const attachmentPrice = (w, a) => round2(attachmentCost(a, weaponRarity(w)) ?? 0);

/** Attachments that are not sold or thrown away with their weapon become loose gear items. Returns their names. */
async function looseAttachments(actor, weapon, list) {
  if (!list.length) return [];
  const rarity = weaponRarity(weapon);
  const docs = list.map(a => ({
    name: a.name, type: "gear",
    system: { ref: a.ref ?? "", table: "Attachments", tableKey: "attachments", load: attachmentLoad(a), cost: attachmentPrice(weapon, a), rarity: attachmentRarity(a, rarity) ?? null, stats: { ...(a.stats ?? {}) }, qty: 1, note: `Taken off ${weapon.name}` }
  }));
  await actor.createEmbeddedDocuments("Item", docs);
  return list.map(a => a.name);
}

export async function sellItem(actor, item) {
  const q = quantityOf(item), unit = round2(item.system.cost);
  const atts = item.type === "weapon" && !q.field ? [...(item.system.attachments ?? [])] : [];
  const r = await Dlg().wait({
    window: { title: `Sell: ${item.name}` }, classes: ["ranger-roll"], position: { width: 440 }, rejectClose: false,
    content: `<div class="roll-form buy-form">
      ${q.field ? `<label>${esc(q.label)} (you have ${q.n})<input type="number" name="qty" value="${q.n}" min="1" max="${Math.max(1, q.n)}" step="1"></label>` : ""}
      <label>Sell for $<input type="number" name="price" value="${marketPrice(item, q.n)}" min="0" step="any" autofocus></label>
      <p class="hint">Market price filled in. Change it for whatever you actually got.</p>
      ${atts.length ? `<fieldset class="sell-atts"><legend>Attachments on it</legend>
        ${atts.map(a => `<div class="sell-att"><label class="check"><input type="checkbox" name="sel_${esc(a.uid)}" checked> Sell ${esc(a.name)}</label>
          <label>$<input type="number" name="price_${esc(a.uid)}" value="${attachmentPrice(item, a)}" min="0" step="any"></label></div>`).join("")}
        <p class="hint">Any you don't sell go into your backpack as loose gear.</p></fieldset>` : ""}
    </div>`,
    render: (event, dialog) => {
      const f = dialog.element.querySelector("form"), qtyEl = f.elements.qty, price = f.elements.price;
      let edited = false;
      price.addEventListener("input", () => { edited = true; });
      qtyEl?.addEventListener("input", () => { if (!edited) price.value = round2(unit * Math.max(0, asNum(qtyEl.value))); });
    },
    buttons: [
      { action: "sell", label: "Sell", icon: "fa-solid fa-coins", default: true, callback: (ev, b) => { const f = b.form.elements; return { qty: f.qty ? Math.min(q.n, Math.max(1, Math.trunc(asNum(f.qty.value)))) : 1, price: Math.max(0, round2(f.price.value)), sold: atts.filter(a => f[`sel_${a.uid}`].checked).map(a => ({ a, price: Math.max(0, round2(f[`price_${a.uid}`].value)) })) }; } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!r) return false;
  const label = `Sold ${item.name}${q.field && r.qty > 1 ? ` ×${r.qty}` : ""}`;
  const soldAtts = r.sold ?? [], keptAtts = atts.filter(a => !soldAtts.some(s => s.a.uid === a.uid));
  if (q.field && r.qty < q.n) await item.update({ [q.field]: q.n - r.qty });
  else {
    const gone = groupOfItem(actor, item);
    await unequipForDelete(actor, gone);
    await actor.deleteEmbeddedDocuments("Item", gone.map(i => i.id));
  }
  const kept = await looseAttachments(actor, item, keptAtts);
  const attTotal = round2(soldAtts.reduce((n, s) => n + s.price, 0)), total = round2(r.price + attTotal);
  await postEntry(actor, makeEntry({
    amount: total, kind: "sale", label, group: groupOf(item.type),
    note: soldAtts.length ? `With attachments: ${soldAtts.map(s => `${s.a.name} ${money(s.price)}`).join(", ")}` : ""
  }));
  ui.notifications.info(`${label}${soldAtts.length ? ` with ${soldAtts.length} attachment${soldAtts.length === 1 ? "" : "s"}` : ""} for ${money(total)}.`);
  if (kept.length) ui.notifications.warn(`${kept.join(", ")} ${kept.length === 1 ? "was" : "were"} not sold and ${kept.length === 1 ? "is" : "are"} now loose gear in your backpack.`);
  return true;
}

/* ---------- deleting what you just bought ---------- */

/** If any of these were bought recently, ask about a refund. Returns "refund" | "delete" | null (cancel). */
export async function askRefund(items, now = Date.now()) {
  const paid = items.filter(i => refundable(i.system.paid, now));
  if (!paid.length) return "delete";
  const total = round2(paid.reduce((n, i) => n + i.system.paid.amount, 0));
  const names = paid.map(i => i.name).join(", ");
  return Dlg().wait({
    window: { title: "Refund?" }, classes: ["ranger-roll"], position: { width: 420 }, rejectClose: false,
    content: `<div class="roll-form"><p>You bought <strong>${esc(names)}</strong> recently for ${money(total)}. Get that money back?</p></div>`,
    buttons: [
      { action: "refund", label: `Refund ${money(total)}`, icon: "fa-solid fa-rotate-left", default: true, callback: () => "refund" },
      { action: "delete", label: "Just delete it", callback: () => "delete" },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
}

/** Delete items from a character, offering a refund for ones just bought. */
export async function deleteWithRefund(actor, items) {
  const choice = await askRefund(items);
  if (!choice) return false;
  const paid = items.filter(i => refundable(i.system.paid));
  const total = round2(paid.reduce((n, i) => n + i.system.paid.amount, 0));
  await unequipForDelete(actor, items);
  // attachments fitted to a deleted weapon are not lost: they become loose gear
  const loose = [];
  for (const w of items.filter(i => i.type === "weapon" && !(i.system.profile?.index > 0) && i.system.attachments?.length)) loose.push(...await looseAttachments(actor, w, [...w.system.attachments]));
  await actor.deleteEmbeddedDocuments("Item", items.map(i => i.id));
  if (loose.length) ui.notifications.warn(`${loose.join(", ")} ${loose.length === 1 ? "was" : "were"} fitted to the weapon and ${loose.length === 1 ? "is" : "are"} now loose gear in your backpack.`);
  if (choice === "refund" && total > 0) await postEntry(actor, makeEntry({ amount: total, kind: "refund", label: `Refund: ${paid.map(i => i.name).join(", ")}`, group: groupOf(paid[0].type) }));
  return true;
}

/* ---------- the ledger itself ---------- */

/** Players may delete entries. They can also undo the entry's effect on cash. */
export async function deleteEntry(actor, id) {
  const e = (actor.system.ledger ?? []).find(x => x.id === id);
  if (!e) return false;
  const how = await Dlg().wait({
    window: { title: "Delete ledger entry" }, classes: ["ranger-roll"], position: { width: 440 }, rejectClose: false,
    content: `<div class="roll-form"><p><strong>${esc(e.label)}</strong> (${e.amount >= 0 ? "+" : ""}${money(e.amount)}).</p>
      <p class="hint">Delete just the record, or also put your cash back the way it was before it?</p></div>`,
    buttons: [
      { action: "undo", label: "Delete and undo its effect on cash", callback: () => "undo" },
      { action: "record", label: "Delete the record only", callback: () => "record" },
      { action: "cancel", label: "Cancel", default: true, callback: () => null }
    ]
  });
  if (!how) return false;
  const upd = { "system.ledger": actor.system.ledger.filter(x => x.id !== id) };
  if (how === "undo") upd["system.cash"] = round2(actor.system.cash - e.amount);
  await actor.update(upd);
  return true;
}

/* ---------- selling attachments ---------- */

/** Sell some of the attachments fitted to a weapon: pick which, set each price (default: its listed cost). */
export async function sellAttachments(actor, item) {
  const group = profileGroup([...actor.items], item), first = group[0];
  const list = first.system.attachments ?? [];
  if (!list.length) return ui.notifications.warn("No attachments are fitted to that weapon.") && false;
  const rarity = first.system.rarity ?? toNum(first.system.stats?.Rarity);
  const rows = list.map(a => ({ a, price: round2(attachmentCost(a, rarity) ?? 0) }));
  const r = await Dlg().wait({
    window: { title: `Sell attachments: ${first.name}` }, classes: ["ranger-roll"], position: { width: 460 }, rejectClose: false,
    content: `<div class="roll-form buy-form">
      ${rows.map(({ a, price }) => `<div class="sell-att"><label class="check"><input type="checkbox" name="sel_${esc(a.uid)}" checked> ${esc(a.name)}</label>
        <label>$<input type="number" name="price_${esc(a.uid)}" value="${price}" min="0" step="any"></label></div>`).join("")}
      <p class="hint">Listed prices filled in. Untick any you want to keep and change a price for what you actually got.</p>
    </div>`,
    buttons: [
      { action: "sell", label: "Sell", icon: "fa-solid fa-coins", default: true, callback: (ev, b) => { const f = b.form.elements; return rows.filter(({ a }) => f[`sel_${a.uid}`].checked).map(({ a }) => ({ a, price: Math.max(0, round2(f[`price_${a.uid}`].value)) })); } },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!r || !r.length) return false;
  const gone = new Set(r.map(x => x.a.uid)), left = list.filter(a => !gone.has(a.uid));
  await actor.updateEmbeddedDocuments("Item", group.map(i => ({ _id: i.id, "system.attachments": left })));
  // taking off a magazine upgrade can leave the weapon holding more than it can carry
  const clamp = [];
  for (const i of group) { const max = weaponInfo(i).capMax; if (max != null && i.system.rounds > max) clamp.push({ _id: i.id, "system.rounds": max }); }
  if (clamp.length) { await actor.updateEmbeddedDocuments("Item", clamp); ui.notifications.warn("The weapon holds fewer rounds without that attachment. The extra rounds are gone from the magazine."); }
  const total = round2(r.reduce((n, x) => n + x.price, 0));
  await postEntry(actor, makeEntry({ amount: total, kind: "sale", label: `Sold attachments: ${r.map(x => x.a.name).join(", ")}`, note: `from ${first.name}`, group: "Attachments" }));
  ui.notifications.info(`Sold ${r.length} attachment${r.length === 1 ? "" : "s"} for ${money(total)}.`);
  return true;
}
