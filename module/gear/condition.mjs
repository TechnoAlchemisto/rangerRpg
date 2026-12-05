/** Weapon Condition: 0 is normal, each malfunction lowers it, and at -3 or lower the weapon is broken. */
export const BROKEN_AT = -3;
/** Condition a repaired weapon comes back with. */
export const REPAIRED_TO = -2;
export const conditionOf = item => Math.trunc(Number(item?.system?.condition) || 0);
/** Broken is simply Condition at -3 or lower, so raising the number by hand lifts the restrictions. */
export const isBroken = item => conditionOf(item) <= BROKEN_AT;
