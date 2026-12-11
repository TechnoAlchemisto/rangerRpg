/** Library and shop filters worth remembering, kept on the Foundry user per character sheet. */
export const DEFAULT_PREFS = { rarity: 4, recommended: false, prioritize: true }; // 4 = the starting rarity of a new character

/** What this user last chose for this character's libraries (defaults for anything not chosen yet). */
export function getPrefs(user, actorId) {
  const saved = user?.getFlag?.("ranger", "libraryPrefs")?.[actorId] ?? {};
  return { ...DEFAULT_PREFS, ...saved };
}

/** Remember part of the choices. Fire and forget: the window does not wait for it. */
export function setPrefs(user, actorId, patch) {
  const next = { ...getPrefs(user, actorId), ...patch };
  return user?.setFlag?.("ranger", `libraryPrefs.${actorId}`, next);
}
