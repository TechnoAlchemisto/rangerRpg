/**
 * The money ledger. Cash is a stored balance: it only changes when an entry is posted here, never because an item
 * was used up, deleted or edited. Pure functions; module/shop.mjs does the Foundry side.
 *
 * An entry: { id, t (ms), amount (signed: + in, - out), kind, label, note, group }
 * kinds: "purchase" | "free" (bought for free) | "sale" | "refund" | "adjust" (the Cash button)
 */
export const KINDS = ["purchase", "free", "sale", "refund", "adjust"];
export const GROUPS = ["Weapons", "Attachments", "Armor and shields", "Gear", "Ammo", "Vehicles", "Other"];
/** Deleting something you bought this recently offers a refund. */
export const RECENT_MS = 2 * 60 * 60 * 1000;

export const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
export const money = n => (n < 0 ? "-" : "") + "$" + Math.abs(round2(n)).toLocaleString("en-US", { maximumFractionDigits: 2 });

const GROUP_OF = { weapon: "Weapons", armor: "Armor and shields", shield: "Armor and shields", gear: "Gear", mt: "Gear", ammo: "Ammo", vehicle: "Vehicles" };
export const groupOf = type => GROUP_OF[type] ?? "Other";

let counter = 0;
const newId = () => globalThis.foundry?.utils?.randomID?.() ?? `e${Date.now().toString(36)}${(counter++).toString(36)}`;

export function makeEntry({ amount, kind, label, note = "", group = "Other", t = Date.now(), id }) {
  return { id: id ?? newId(), t, amount: round2(amount), kind, label: String(label ?? "").trim() || "Entry", note: String(note ?? "").trim(), group };
}

/** What the balance becomes after posting entries. */
export const applyEntries = (cash, entries) => round2(entries.reduce((n, e) => n + e.amount, Number(cash) || 0));

/** Newest first, for display. */
export const newestFirst = ledger => [...(ledger ?? [])].sort((a, b) => (b.t ?? 0) - (a.t ?? 0));

/** The balance the ledger started from: whatever the cash is beyond the entries (starting cash, or entries since deleted). */
export const openingBalance = (cash, ledger) => round2((Number(cash) || 0) - (ledger ?? []).reduce((n, e) => n + e.amount, 0));

/** Money spent per category: purchases count, refunds and sales give it back. Cash adjustments are not spending. */
export function spentByGroup(ledger) {
  const out = new Map();
  for (const e of ledger ?? []) {
    if (!["purchase", "refund", "sale"].includes(e.kind)) continue;
    out.set(e.group, round2((out.get(e.group) ?? 0) - e.amount));
  }
  return GROUPS.filter(g => out.has(g)).map(g => ({ group: g, amount: out.get(g) }));
}

/** Can the character pay this price? If not, how far short are they. */
export function planPayment(cash, price) {
  const p = Math.max(0, round2(price)), c = Math.max(0, round2(cash));
  return p <= c ? { ok: true, price: p } : { ok: false, price: p, short: round2(p - c), cash: c };
}

/**
 * The ledger entry for buying something. `how` is how a shortfall was settled:
 * "pay" (normal), "free" (bought for free), "zero" (cash set to 0 and bought).
 */
export function purchaseEntry({ label, group, price, cash, how = "pay", note = "", t }) {
  const p = Math.max(0, round2(price));
  if (how === "free") return makeEntry({ amount: 0, kind: "free", label, group, t, note: [`Bought for free (price was ${money(p)})`, note].filter(Boolean).join(". ") });
  if (how === "zero") return makeEntry({ amount: -Math.max(0, round2(cash)), kind: "purchase", label, group, t, note: [`Short of the ${money(p)} price: cash set to $0`, note].filter(Boolean).join(". ") });
  return makeEntry({ amount: -p, kind: "purchase", label, group, t, note });
}

/** Was this bought recently enough to offer a refund when it is deleted? `paid` = { amount, t }. */
export const refundable = (paid, now = Date.now()) => !!paid && paid.amount > 0 && now - (paid.t ?? 0) <= RECENT_MS;

/** Market value for selling: unit cost times how many there are. */
export function marketPrice(item, qty) {
  return round2((Number(item.system?.cost) || 0) * (Number(qty) || 0));
}
