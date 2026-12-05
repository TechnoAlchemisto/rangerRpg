import { esc } from "./util.mjs";

/** A grenade has just been thrown: one fewer in the stack, and it is gone when the last one is used. */
export async function spendGrenade(actor, item) {
  const left = Math.max(0, Math.trunc(item.system.qty ?? 1) - 1);
  if (left > 0) {
    await item.update({ "system.qty": left });
    return left;
  }
  const name = item.name;
  await item.delete();
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><strong>${esc(actor.name)}</strong> has thrown their last <em>${esc(name)}</em>. It is removed from the inventory.</p>`
  });
  return 0;
}
