/**
 * Ponchos: only one can be worn at a time, and the Blast Poncho (single use) stops the HP damage of
 * non-penetrating explosives. The Spallgard Poncho's Deflect is read from its tags like any worn armor
 * (see equip.mjs), and Deflect never stacks because the best worn value is used.
 * Not applied: the Aramid Poncho's +4 to resist incendiary weapons.
 */
const tagsOf = item => {
  const k = Object.keys(item.system?.stats ?? {}).find(n => /tags/i.test(n));
  return String(k ? item.system.stats[k] ?? "" : "");
};

export const isPoncho = item => item.type === "armor" && /\bponcho\b/i.test(item.name ?? "");

/** Armor whose tags say non-penetrating explosives do no damage to health (the Blast Poncho). */
export const isBlastPoncho = item => item.type === "armor" && /non-penetrating\s+explosives/i.test(tagsOf(item));

/** The worn Blast Poncho that still works (not spent), or undefined. */
export const activeBlastPoncho = items => [...items].find(i => isBlastPoncho(i) && i.system?.equipped && !i.system?.spent);

/** After damage was applied to a character: the Blast Poncho that saved them is spent. */
export async function spendBlastPoncho(actor, result) {
  if (!result.hits?.some(h => h.blastPoncho)) return null;
  const item = activeBlastPoncho(actor.items ?? []);
  if (!item) return null;
  await item.update({ "system.spent": true });
  return item;
}

export const BLAST_PONCHO_NOTE = name => `${name} stopped the blast's damage to HP and is spent (Single Use). Repair it from its ⋮ menu.`;
