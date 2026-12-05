import { esc } from "./util.mjs";

/** A grenade that is carried in numbers and has none left. It stays on the sheet, flagged Depleted. */
export const isDepleted = (info, item) => !!info.grenade && Math.trunc(item.system.qty ?? 0) <= 0;

/** A grenade has just been thrown: one fewer in the stack. The last one stays in the inventory, flagged Depleted. */
export async function spendGrenade(actor, item) {
  const left = Math.max(0, Math.trunc(item.system.qty ?? 1) - 1);
  await item.update({ "system.qty": left });
  if (left === 0) {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<p><strong>${esc(actor.name)}</strong> has thrown their last <em>${esc(item.name)}</em>. It stays in the inventory, flagged Depleted (quantity 0).</p>`
    });
  }
  return left;
}
