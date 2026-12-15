/** The weapons pinned to the overview, in the order they were added. A pinned weapon brings its other profiles with it. */
export function overviewWeaponItems(items) {
  const out = [];
  let pinned = false;
  for (const i of items) {
    if (i.type !== "weapon") continue;
    const p = i.system.profile;
    if (!(p?.index > 0)) pinned = !!i.system.onOverview; // a main weapon (or a single-profile one) decides for the profiles after it
    if (pinned) out.push(i);
  }
  return out;
}
