import { attachmentCost, toNum } from "./attachments.mjs";
import { weaponCount } from "./gear/weapon.mjs";

const GROUP = { weapon: "Weapons", armor: "Armor and shields", shield: "Armor and shields", gear: "Gear", mt: "Gear", ammo: "Ammo", vehicle: "Vehicles" };
export const GROUPS = ["Weapons", "Attachments", "Armor and shields", "Gear", "Ammo", "Vehicles"];
const round2 = n => Math.round(n * 100) / 100;

/**
 * Every purchase that counts against the character's cash, one line each: { group, name, detail, amount }.
 * The sheet's "cash left" is the starting cash minus the total of these lines.
 */
export function spendingLines(items) {
  const lines = [];
  const add = (group, name, detail, amount) => { if (amount) lines.push({ group, name, detail, amount: round2(amount) }); };
  for (const item of items) {
    const s = item.system ?? {};
    if (item.type === "certification") continue;
    if (item.type === "ammo") {
      if (s.bought) add("Ammo", item.name, `${s.current ?? 0} rounds × $${s.cost ?? 0}`, (s.cost ?? 0) * (s.current ?? 0));
      continue;
    }
    const qty = item.type === "weapon" ? weaponCount(item) : ["armor", "shield"].includes(item.type) ? 1 : (s.qty ?? 1);
    if (s.bought) add(GROUP[item.type] ?? "Gear", item.name, qty !== 1 ? `${qty} × $${s.cost ?? 0}` : "", qty * (s.cost ?? 0));
    if (item.type === "weapon" && s.attachments?.length && !(s.profile?.index > 0)) {
      const rarity = s.rarity ?? toNum(s.stats?.Rarity);
      for (const a of s.attachments) if (a.bought) add("Attachments", a.name, `on ${item.name}`, attachmentCost(a, rarity) ?? 0);
    }
  }
  return lines;
}

export const totalSpent = items => round2(spendingLines(items).reduce((n, l) => n + l.amount, 0));

/** The lines grouped for display, in a fixed order, with a subtotal for each group. */
export function groupedSpending(items) {
  const lines = spendingLines(items);
  return GROUPS.map(g => {
    const rows = lines.filter(l => l.group === g);
    return { group: g, rows, subtotal: round2(rows.reduce((n, l) => n + l.amount, 0)) };
  }).filter(g => g.rows.length);
}
