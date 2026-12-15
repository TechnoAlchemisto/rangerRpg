/**
 * Optional rules, switched on for one character in that character's Debug settings (flag `ranger.options` on the actor, off by default).
 *  - simpleAmmo: only the ammo in a weapon is tracked; standard ammo never runs out; special ammo is a one-time purchase.
 *  - simpleLoad: Load is not tracked; a manual "Overweight" toggle applies the Over Encumbered penalties.
 *  - staticDamage: damage dice are replaced by their average.
 */
export const OPTIONS = {
  simpleAmmo: {
    label: "Simple Ammo",
    hint: "Only the ammo loaded in a weapon is tracked, and you always have extra standard ammo. Special ammo is bought once as a lump sum (cost × 50) and kept forever. Greatly helps explosive and automatic weapons."
  },
  simpleLoad: {
    label: "Simple Load",
    hint: "Load is not tracked. Use common sense for what a character can carry, and tick Overweight on the sheet when they carry too much. Makes heavy weapons and armor stronger."
  },
  staticDamage: {
    label: "Static Damage",
    hint: "Damage dice are replaced by their average (2d8 + 3 is always 12). Faster play, but Resist and Deflect on armor get less effective."
  }
};

/** Is this optional rule on for this character? (Off for anyone without the flag, such as NPCs.) */
export function option(key, actor) {
  try { return !!(actor?.flags?.ranger?.options ?? actor?.getFlag?.("ranger", "options"))?.[key]; } catch { return false; }
}

/** All of a character's optional rules: { simpleAmmo, simpleLoad, staticDamage }. */
export const optionsOf = actor => Object.fromEntries(Object.keys(OPTIONS).map(k => [k, option(k, actor)]));

/** A special ammo type costs this many times its listed price, once (Simple Ammo). */
export const SPECIAL_AMMO_FACTOR = 50;

/**
 * The average of a damage formula such as "2d8 + 3", rounded to the nearest whole number (halves go up), or null if the
 * formula is not just dice and numbers.
 */
export function averageDamage(formula) {
  const f = String(formula ?? "").replace(/\s+/g, "");
  if (!f || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/i.test(f)) return null;
  let total = 0;
  for (const m of f.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/gi)) {
    const sign = m[1] === "-" ? -1 : 1;
    total += sign * (m[3] ? (Number(m[2] || 1) * (Number(m[3]) + 1)) / 2 : Number(m[4]));
  }
  return Math.max(0, Math.floor(total + 0.5));
}

/** Ammo that changes the weapon (any modifier or tag) is "special"; plain standard ammo is not. `stats` = the catalog fields. */
export function isSpecialAmmo(stats = {}) {
  const mods = ["Accuracy", "Recoil", "Range", "Damage", "Penetration"].some(k => {
    const v = stats[k];
    return v !== undefined && v !== null && String(v).trim() !== "" && String(v).trim() !== "-" && Number(v) !== 0;
  });
  const key = Object.keys(stats).find(k => /tags/i.test(k));
  const tags = String(key ? stats[key] ?? "" : "").split(/[,\n]/).some(t => t.trim() && !/^-+$/.test(t.trim()) && !/^see weapon$/i.test(t.trim()));
  return mods || tags;
}
