import { normalizeCreature, num } from "./damage.mjs";

/** GM-only creature tracker, saved in a world setting until each creature is marked defeated. */
const KEY = "creatures";
const clone = v => foundry.utils.deepClone(v);

export const allCreatures = () => clone(game.settings.get("ranger", KEY)?.list ?? []);
export const activeCreatures = () => allCreatures().filter(c => !c.defeated);
const save = list => game.settings.set("ranger", KEY, { list });

/** "Creature 1", "Creature 2"... for creatures left unnamed. */
export function nextName(list = allCreatures()) {
  const used = list.map(c => /^Creature (\d+)$/.exec(c.name ?? "")).filter(Boolean).map(m => Number(m[1]));
  return `Creature ${Math.max(0, ...used) + 1}`;
}

/**
 * Build a creature from dialog fields. Blank fields count as 0. A new creature's max values start at what was entered;
 * an existing creature keeps its max unless the entered value is higher.
 */
export function creatureFromFields(f, existing = null) {
  const prior = existing ? normalizeCreature(existing) : null;
  const hpValue = Math.trunc(Number(f.hp)) || 0;
  const raw = {
    id: existing?.id ?? foundry.utils.randomID(),
    name: f.name?.trim() || existing?.name || nextName(),
    defeated: false,
    shield: { value: num(f.shield), max: prior?.shield.max ?? 0, mitigation: num(f.mitigation), ablative: { value: num(f.shieldAblative), max: Math.max(prior?.shield.ablative?.max ?? 0, num(f.shieldAblative)) } },
    armor: { value: num(f.armor), max: prior?.armor.max ?? 0, rating: num(f.rating), resist: num(f.resist), deflect: num(f.deflect), suit: !!f.suit, ablative: { value: num(f.ablative), max: Math.max(prior?.armor.ablative.max ?? 0, num(f.ablative)) } },
    hp: { value: hpValue, max: prior?.hp.max ?? 0, resist: num(f.hpResist) }
  };
  return normalizeCreature(raw);
}

/** Insert or replace a creature (matched by id) and save the list. */
export async function saveCreature(creature) {
  const list = allCreatures();
  const i = list.findIndex(c => c.id === creature.id);
  const plain = { id: creature.id, name: creature.name, defeated: !!creature.defeated, shield: creature.shield, armor: creature.armor, hp: creature.hp };
  if (i >= 0) list[i] = plain; else list.push(plain);
  await save(list);
  return plain;
}

/** Delete a creature (used when a resolve that created it is undone). */
export async function removeCreature(id) {
  await save(allCreatures().filter(c => c.id !== id));
}

export async function markDefeated(id, defeated = true) {
  const list = allCreatures();
  const c = list.find(x => x.id === id);
  if (!c) return null;
  c.defeated = defeated;
  await save(list);
  return c;
}
