import { esc } from "./util.mjs";

const SETTING = "autoDeleteGrenades";
const autoDelete = () => { try { return !!game.settings.get("ranger", SETTING); } catch { return false; } };

/** A grenade has just been thrown: remove it for players who chose that, otherwise flag it as used. */
export async function markGrenadeUsed(actor, item) {
  if (autoDelete()) {
    await item.delete();
    return "deleted";
  }
  await item.update({ "system.used": true });
  return "used";
}

/** Clicking the yellow "Used" tag: remove the grenade, keep it (clear the flag), or always remove used grenades. */
export async function resolveUsedGrenade(actor, item) {
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: `Used: ${item.name}` },
    classes: ["ranger-roll"],
    position: { width: 430 },
    content: `<p>You threw <strong>${esc(item.name)}</strong>. Remove it from your inventory, or keep it (you have more, or it was a mistake)?</p>`,
    rejectClose: false,
    buttons: [
      { action: "remove", label: "Remove from inventory", icon: "fa-solid fa-trash", default: true, callback: () => "remove" },
      { action: "keep", label: "Clear used flag", icon: "fa-solid fa-rotate-left", callback: () => "keep" },
      { action: "always", label: "Always delete used grenades", icon: "fa-solid fa-bomb", callback: () => "always" },
      { action: "cancel", label: "Cancel", callback: () => null }
    ]
  });
  if (!choice) return null;
  if (choice === "keep") { await item.update({ "system.used": false }); return choice; }
  if (choice === "always") await game.settings.set("ranger", SETTING, true);
  await item.delete();
  return choice;
}
