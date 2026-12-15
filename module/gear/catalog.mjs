/** Loads the bundled gear catalog (data/catalog.json, exported from the web app). */

const tagKey = n =>
  String(n).toLowerCase()
    .replace(/^\(\s*[+-]\s*\)\s*/, "")
    .replace(/\s*\(.*\)\s*$/, "")
    .replace(/\s+x$/, "")
    .replace(/[\s\d.+-]+$/, "")
    .trim();

export class Catalog {
  constructor(data) {
    this.tables = data.tables ?? [];
    this._tagList = (data.tags ?? []).map(t => ({ name: t.name, section: t.section ?? "" }));
    this._sections = new Map();
    for (const t of this._tagList) { const k = tagKey(t.name); (this._sections.get(k) ?? this._sections.set(k, new Set()).get(k)).add(t.section); }
    // A tag listed again on another page as just "*See armor tag" must not hide the real text
    const pointer = t => /^\s*\*?\s*see\b/i.test(t.effect ?? "");
    this._tags = new Map((data.tags ?? []).filter(t => !pointer(t)).map(t => [tagKey(t.name), t.effect]));
    for (const t of (data.tags ?? []).filter(pointer)) if (!this._tags.has(tagKey(t.name))) this._tags.set(tagKey(t.name), t.effect);
    if (this._tags.has("min. distance")) this._tags.set("min. dist", this._tags.get("min. distance")); // weapons write it "Min. Dist 10"
  }
  table(key) { return this.tables.find(t => t.key === key); }
  findItem(id) { return this.table(String(id).split(":")[0])?.items.find(i => i.id === id); }
  /** Tag names the rules define, for suggestions (e.g. "Crit X"). Pass sections to keep to those pages of the rules. */
  tagNames(sections) { return this._tagList.filter(t => !sections || sections.includes(t.section)).map(t => t.name); }
  /** Can this tag go on an item whose tags come from these rule sections? Tags the rules don't know (custom ones) are always fine. */
  tagAllowed(name, sections) {
    const known = this._sections.get(tagKey(name)) ?? (tagKey(name) === "min. dist" ? this._sections.get("min. distance") : undefined);
    return !known || !sections || sections.some(s => known.has(s));
  }
  /** Rules text for a tag such as "Crit 18" or "Unreliable 2". Empty string if unknown. */
  tagEffect(name) { return this._tags.get(tagKey(name)) ?? ""; }
}

let promise;
export function getCatalog() {
  promise ??= fetch(foundry.utils.getRoute("systems/ranger/data/catalog.json"))
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then(data => new Catalog(data))
    .catch(err => {
      console.error("RANGER | could not load the gear catalog", err);
      promise = undefined;
      return new Catalog({});
    });
  return promise;
}
