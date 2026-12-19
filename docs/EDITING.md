# Editing RANGER by hand

Where to change rules, text and numbers without touching the sheet code. Paths are from the repo root.
After any edit: bump `version` in `system.json`, merge to `main`, and the release workflow publishes it (Forge then offers the update).

Two kinds of edit:

- **Data edits** (`data/catalog.json`, `lang/en.json`): plain JSON. No code knowledge needed, but one missing comma breaks the whole file, so paste it into a JSON checker first. If `catalog.json` fails to load, the library and tag tooltips are empty and the console says "could not load the gear catalog".
- **Rules edits** (`module/*.mjs`): small JavaScript constants and formulas. Each is named below.

Existing characters keep their own copies of items. Editing the catalog changes what you add **from now on**; it does not change items already on a sheet.

---

## 1. Weapons, armor, gear, ammo, vehicles (`data/catalog.json`)

The file has `version`, `source`, `updated`, `tables` and `tags`.

`tables` is a list; each table has a `key` and an `items` list:

| key | what it is | item type created |
|---|---|---|
| `weapons`, `unique` | guns, melee, thrown | weapon |
| `ammo` | ammo stacks | ammo |
| `attachments` | weapon attachments | (fitted to weapons) |
| `armor` | armor | armor |
| `shields` | shields | shield |
| `gear`, `mts` | backpack gear, mission-tools | gear / mt |
| `vehicles` | vehicles | vehicle |

(The key-to-type mapping is `TABLE_TYPE` in `module/gear/profiles.mjs`.)

One item looks like this:

```json
{
  "id": "weapons:wrist-breaker",
  "name": "Wrist Breaker",
  "section": "",
  "load": 2, "rarity": 2, "cost": 150,
  "fields": {
    "LD": 2, "Name": "Wrist Breaker", "Standard Ammo": "12 Gauge (Buckshot)",
    "Tags": "Anti-Personnel, CQB, Concealable, Sidearm",
    "Auto": 1, "Capacity": "1 s", "Accuracy": -2, "Recoil": 0, "Range": 6,
    "Damage": "1d6 + 5", "Penetration": 0, "Condition": "-", "Type": "Pistol",
    "Rarity": 2, "Cost": 150, "Description": "..."
  }
}
```

Tips:

- **Stats the sheet reads come from `fields`** (Accuracy, Recoil, Range, Damage, Penetration, Auto, Capacity, Tags, Type, Standard Ammo, Condition). `load`, `cost` and `rarity` at the top level are the numbers used for Load and the shop price; keep them in step with `LD` / `Cost`.
- **`id`** must be unique and stay the same once characters own the item (it is how "Fit to weapon", ammo matching and the shop find things). Format is `<table key>:<slug>`.
- **Tags** are one comma-separated string in `fields.Tags` (armor and shields use `Effects & Tags` / `Tags`). A number after a tag is its value: `Crit 18`, `Auto 3`, `Unreliable 2`, `Shock 14`, `Deflect 3`, `Ablative 3`, `Mitigation 2`.
- **Capacity** is `"<number> <letter>"` (e.g. `"1 s"`). The parser is `parseCapacity` in `module/gear/weapon.mjs`.
- **Type** decides which weapon skill is used (Pistol, Shotgun, Longarm, Carbine, Heavy, Ordnance, Exotic, Melee). The map is `TYPE_SKILL` at the top of `module/gear/weapon.mjs`.
- **Several fire modes in one weapon:** put one line per mode in each field (same number of lines). The sheet splits them into profiles (`splitProfiles` in `module/gear/profiles.mjs`).
- **Ammo class matching** (which stack a gun draws from) is by the `Ammo Class` / `Standard Ammo` text. Aliases such as `.44` → `.44 Magnum` are in `CLASS_ALIAS` in `module/ammo.mjs`.
- **Armor / shield numbers** that Equip fills in are read from the fields named `Armor Rating`, `Armor Health`, `Shield Health` and from tags (`Resist`, `Deflect`, `Ablative`, `Mitigation`). See `wornNumbers` in `module/equip.mjs`. Armor with no rating, Armor Health or Ablative (the Poncho) counts as an "accessory" worn on top of the main armor.
- The catalog was exported from `RANGER Gear (Production).xlsx` (`source` field). **There is no importer in this repo**, so a catalog regenerated from the spreadsheet needs the export script that produced it; hand edits here will be overwritten if you re-export. Pick one source of truth.

You can also change a single item on a character without touching the catalog: the **⋮ menu → Edit profile** on any row edits its stats and tags.

## 2. Tags (rules text and which tags exist)

Also in `data/catalog.json`, under `tags`:

```json
{ "name": "Shock X", "effect": "…text shown in the tooltip and on cards…", "section": "Weapons and ammo" }
```

- `name` ends in ` X` for tags with a number. `X` in `effect` is replaced by the actual number on the sheet tooltip (`withValue` in `module/gear/display.mjs`).
- `section` is one of **Weapons and ammo**, **Armor**, **Shields**, **Vehicle**. It controls which tags the ⋮ → Edit profile editor offers for each kind of item, and blocks (e.g.) weapon tags on armor.
- Matching ignores case, a trailing number, and anything in parentheses (`tagKey` in `module/gear/catalog.mjs`). `Min. Dist` is treated as `Min. Distance`.
- **Changing the text of a tag only changes the tooltip.** What a tag *does* in a roll is code, and only some tags are automated:

| Tag | Where it acts |
|---|---|
| Crit X, Multi-Shot, Auto, Unwieldy, Reliable, Unreliable, Finesse, Sidearm, CQB, Slow, Two-Handed, Superheavy, Powered, Partial/Long Reload, Rupture, Shallow, Flame, Anti-Personnel, Anti-Armor, Rending, Explosive, Power-Attack, Overcharge, Min. Dist | read in `weaponInfo` (`module/gear/weapon.mjs`), used by `module/attack.mjs` and `module/attack-roll.mjs` |
| Anti-Personnel, Anti-Armor, Deflect, Resist, Ablative, Mitigation, Suit, Disrupting | damage maths in `module/damage.mjs` |
| Shock, Sleep, Incendiary, Knockback | shown as a line on the attack card (wording in `HIT_EFFECTS`, `module/attack-roll.mjs`); you resolve them by hand |
| Reinforced | vehicles (`reinforcedOf`, `module/vehicles.mjs`) |

A brand-new tag name is fine: it shows its tooltip and does nothing else. Giving it behaviour needs a code change in the places above.

## 3. Skill names, descriptions, attributes, max level (`module/config.mjs`)

`RANGER` in `module/config.mjs` holds:

- `maxLevel` (default 10; the level cap and the max-level bonuses key off it).
- `attributes` (Agility, Body, Ego, Wits): display names.
- `skills`: label, description, and flags. `pres: true` adds Presence to the roll; `rep: true` adds "+Rep" to its note.
- `weaponSkills`: label and description.
- `luckUses`: the list shown under Luck.
- `bonusStats`: labels for the manual bonus fields.

**Renaming the label or description is safe.** Do not change the *keys* (`knowledgeSurvival`, `longarm`, …): characters store their skill points under those keys, so a changed key orphans the saved points. Adding a skill means adding it here and it appears on the sheet; points are stored for it automatically (`defineSchema` in `module/data/actor-ranger.mjs` loops over this list).

Some sheet wording (tab names, labels) lives in the templates under `templates/`, and `lang/en.json` holds the system's name and item type names.

## 4. Level-up logic and budgets (`module/rules.mjs`)

All the point rules are one-liners at the top of this file:

| Rule | Function | Current |
|---|---|---|
| Main weapon skill | `mainWeaponSkill(level)` | level + 1 |
| Secondary weapon skill | `secondaryWeaponSkill(level)` | floor((level + 1) / 2) |
| Certification points gained at a level | `certPointsForLevel(level)` | 2 on odd levels, 1 on even |
| Attribute points to spend | `attributeBudget(level)` | 7 + (level − 1) |
| General skill points to spend | `skillBudget(level, wits)` | 4 + 2×floor(Wits/2) + 2×floor(level/2), +4 at max level |

`levelUp(system)` produces the Level up button's changes and the messages it shows (cert points, "+1 attribute point", the max-level extras: +1 Luck, +1 Wound, +2 Initiative). `levelDown` reverses the cert points and Luck. The "Spent / budget" counters on the sheet only *display* these budgets; nothing stops a player going over.

Change `maxLevel` in `config.mjs` and the max-level bonuses in `deriveStats` / `levelUp` together.

## 5. Derived stats and formulas (`module/rules.mjs`, `deriveStats`)

| Stat | Current formula |
|---|---|
| Max Wounds | 2 + floor(Body / 3) + bonus, +1 at max level |
| Max HP | 10 + Body + bonus |
| Evasion | 10 + bonus |
| Initiative | round(Agility + Wits) + bonus, +2 at max level |
| Speed | round(6 + Agility / 2) + bonus, +2 if Powered |
| Advance | floor(Speed / 2) + bonus |
| Max Load | 26 + 3 × Body + bonus, +30 if Powered |
| Presence (PRES) | round(Ego / 2) |
| Melee Penetration bonus | round(Body / 2) |

`roundAway` rounds halves away from zero. The "bonus" values are the manual boxes on the sheet.

Where those results are used:

- **Presence** is added to Commerce, Charm, Empathy and Intimidate because they have `pres: true` in `config.mjs`.
- **Melee Penetration** is added to a melee weapon's Pen in `computeModifiers` (`module/attack.mjs`: `const pen = …`), except for Finesse weapons. Suit armor removes the bonus against suit-armored targets (`module/damage.mjs`).
- **Powered armor** effects: Speed/Load above, plus Unwieldy −4 (`weaponInfo`), one-handed −3 instead of −8 and superheavy mounting waived (`module/attack.mjs`).

### Load (`prepareDerivedData` in `module/data/actor-ranger.mjs`)

- Weapons: weapon count × `load`, plus attachment load.
- Armor and shields: 1 × `load` each (worn or not).
- Gear and everything else: quantity × `load`.
- Ammo: load per round × rounds, summed over all stacks, then **rounded down**. Less than 20 loose rounds (0.05 each) weighs nothing.
- Items flagged **Ignore Load** (⋮ menu) are skipped. Plus the manual "extra load" box.
- Overloaded = Load > Max Load (only a warning).

## 6. Combat numbers (`module/attack.mjs`, `module/attack-roll.mjs`, `module/damage.mjs`)

**To hit** (`computeModifiers`): Skill + weapon Accuracy + Aim (+2 on a quick attack) + Cover (`COVER`: soft −3, hard −6) + Unwieldy, one-handed, off-hand −4, dual auto −4, superheavy unmounted −6, pitch black −10, extreme range −10, + manual modifier.
Advantage/disadvantage cancel one-for-one; each extra net advantage adds +3 (`3 * (net - 1)`); net −2 is an automatic miss. Low light, outside range, and a target in melee are each a disadvantage; beyond double range is an automatic miss unless "extreme range" is ticked.
A hit needs the natural d20 + modifiers ≥ the target's Evasion (default 10; 10 for thrown explosives). A natural roll at or above **Crit X** (default 20; stealth lowers it by 4, minimum 2) is a critical hit.

**Malfunctions** (`malfunctionOutcome` in `module/attack.mjs`): roll 1d8 + weapon Condition + Reliable. 8+ nothing, 4–7 minor jam (Half Action to clear), 1–3 major jam (Full Action), 0 or less broken. Condition −1 per jam; **Broken at −3** and **repair resets to −2** (`BROKEN_AT`, `REPAIRED_TO` in `module/gear/condition.mjs`). The jam threshold (which natural rolls trigger the table) is the weapon's Unreliable value (1 if none), +1 once 3 or more shots are fired; it is set in `resolveAttack` in `module/attack.mjs`.

**Damage order** (`resolveHit` in `module/damage.mjs`): Shield (minus Mitigation) → Armor (Deflect check, then Armor Rating vs Penetration, then Resist) → HP. Ablative plating is hit before Armor HP: 1 use per hit, 2 if the damage (after Anti-Armor doubling) is over 12. Anti-Personnel doubles HP damage; Anti-Armor doubles armor damage; Disrupting doubles shield damage. Two assumptions are noted in the README: Deflect is checked before Resist, and HP Resist is a flat reduction per hit.

**Vehicles** (`module/vehicles.mjs`): the `TABLES` object maps each chunk (Light / Medium / Severe) and d4 result to a complication; `COMPLICATIONS` holds the label, effect text, whether it stays on the vehicle, and any speed change (−10 / −20). Armor HP is split into three chunks by `splitChunks`.

**Money** (`module/ledger.mjs`): `RECENT_MS` (2 hours) is how recently an item must have been bought for a delete to offer a refund. `GROUPS` are the spending categories.

**Dice**: attribute and skill checks are 3d6 + modifier (`module/dice.mjs`); weapon skill rolls are 1d20 (2d20 keep high/low for advantage/disadvantage, in `module/attack-roll.mjs`).

## 7. Looks

`styles/ranger.css` holds all colours (CSS variables near the top) and layout. Templates are in `templates/` (`actor/ranger-sheet.hbs` is the character sheet).

## 8. Checking your change

There is no build step. After editing:

1. Validate JSON edits (any JSON validator).
2. Bump `version` in `system.json` and merge to `main`; wait about a minute for the release, then update the system on Forge and reload the world.
3. If the sheet goes blank or items stop loading, open the browser console (F12). The error names the file and line; reverting your last edit fixes it.

## 9. NPCs / enemies

- **Actor type:** `npc` (`module/data/actor-npc.mjs`). Stats are typed in, never derived (evasion, initiative, move, advance, attributes, health pools). Its health fields use the same names as a Ranger's so the damage engine treats both alike.
- **Loadouts:** `system.loadouts` is a list of named sets: `{ id, name, attacks[], armorMax, rating, resist, deflect, ablative, shieldMax, mitigation, suit, note }`. `activeLoadout` is the id in use. Picking another loadout on the sheet puts that set's armor, shield and ablative on the NPC at full (`loadoutUpdate` in `module/npc.mjs`). Editing a number on the active loadout also changes the live number.
- **Attack row:** `{ id, name, hit, damage ("1d8 + 2"), pen, auto, range, recoil, tags, melee, ammo, ammoMax, note }`. `ammoMax` 0 means no limit; a one-use grenade is `ammo 1, ammoMax 1`. Tags are read by `attackInfo` in `module/npc.mjs`: Crit X, Multi-Shot X, Auto X, Rupture X, Anti-Personnel, Anti-Armor, Disrupting, Flame, Explosive, Shallow, Melee.
- **Deal damage:** `module/npc-attack.mjs`. The prompt shows the attack's numbers and lists every character: tokens on the scene first (your targeted ones pre-filled), then everyone else in the world, so a character with no token here can still be hit. Each target is a separate attack that rolls d20 + Hit against that target's Evasion and rolls damage. The roll card then has an **Apply Damage** button (GM or the target sheet's owner): it works the damage out against the sheet as it is at that moment, puts it on the sheet, and posts a result card with an Undo. Elite and variant effects are shown as reminders, not automated.
- **Behaviors:** the blurbs shown when you hover a behavior chip are `behaviors` in `module/config.mjs`; the first word of an NPC's Behavior picks the blurb.
- **Display order** of Shield, Ablative, Armor, HP and Wounds (the order damage gets through) is the `bars` list in `module/sheets/ranger-sheet.mjs` and `module/sheets/npc-sheet.mjs`.

### Enemy compendium

The enemies in the Compendium sidebar ("Enemies") come from plain JSON files in `packs/_source/enemies/`, one per enemy. **Edit those files, not the compendium.** The release workflow compiles them into the real pack (`scripts/build-packs.mjs`), so a new release replaces the pack's contents.

- To add an enemy: copy a file, give it a new 16-character `_id` (letters and digits only) and set `_key` to `"!actors!"` followed by the same id. The build stops with a clear message if either is wrong.
- The easiest way to author one: build it on the NPC sheet in Foundry, then copy the numbers into a JSON file (right-click the actor → Export Data gives its JSON).
- Changing a file does not change enemies already dragged into a world; those are copies.
- Test a build locally: `npm i @foundryvtt/foundryvtt-cli` then `node scripts/build-packs.mjs`.

### NPC gear from the gear list

- **On the sheet:** in **Edit stat block**, the *Equipment from the gear list* section adds weapons, armor, shields and ammo from the same library characters use (free, no cash). They are ordinary items on the NPC, so special ammo (**Reload** draws from the NPC's ammo stacks), attachments (**Mods**) and tags all work as they do for characters. Tick an item to put it in the loadout shown above; armor and shields in a loadout are worn when that loadout is picked, and their numbers replace the typed ones. A weapon you add joins the loadout in use and starts loaded.
- **Skill mod:** each weapon has a *Skill mod*, what that NPC adds to the attack roll in place of a weapon skill. The weapon's own Accuracy (with attachments and ammo) is added to it. It lives on the item as `system.npcHit` (`module/data/item-models.mjs`).
- **Typed attacks still work** alongside catalog weapons, for creatures like the Deer.
- **In a compendium entry,** instead of copying items you can name catalog gear. Put this in the actor's source JSON (`packs/_source/enemies/*.json`) as `"flags": { "ranger": { "gearPlan": { ... } } }`:

```json
"gearPlan": {
  "items": [
    { "key": "gun", "id": "weapons:six-six-compact", "npcHit": 6 },
    { "key": "vest", "id": "armor:steel-vest" }
  ],
  "loadouts": { "<a loadout id>": ["gun", "vest"] }
}
```

  When that enemy is created in a world, the items are made from the catalog, loaded, and added to the named loadouts, then the plan is removed. Ids are the catalog ids in `data/catalog.json`. An id that isn't in the catalog is skipped with a console warning.

**Ammo for NPCs:** *Always has ammo to reload* (`system.infiniteAmmo`, on by default) makes Reload just fill the weapon again: no ammo stacks, no prompt. Untick it on an NPC to give it ammo items and use special ammo; Reload then works as it does for characters.

**NPC attacks:** an NPC attacks in the same window as a character (quick or full attack, aiming, cover, advantage), plus a target picker. An innate attack row is read as a weapon by `rowToWeaponInfo` in `module/npc.mjs`, so its Hit is the weapon's Accuracy and its tags (Crit, Auto, Rupture, Melee...) work as they do on gear. An attack with no *Ammo max* (melee, for instance) tracks no ammo and has no "Don't spend ammo" box. Damage numbers on cards are big; hover one for how it was rolled (`damageNumber` in `module/breakdown.mjs`, size in `.dmg-big` in `styles/ranger.css`).

**Custom loadout:** every enemy's Loadout menu ends with *Custom (start empty)*. Picking it adds a loadout with no attacks, gear or armor (marked `custom: true`), so you can add weapons from scratch with *+ Add attack* or *Add gear*. The preset loadouts are left untouched; switch back to any of them from the same menu (`customLoadout` in `module/npc.mjs`).

**Humanoid flag:** tick *Humanoid* in an enemy's stat block (`system.humanoid`) to give its attacks the full weapon window (quick or full attack, aiming, cover). Without it, the enemy gets a short window with shots, an Other modifier and advantage or disadvantage (`module/apps/npc-attack-dialog.mjs`). Either way an attack with no target rolls against Evasion 10 and has no Apply Damage button. In the compendium JSON it is `"humanoid": true`.

**Gear and innate attacks:** a humanoid's sheet has one *Gear and attacks* section: the Loadout menu, then (in Edit stat block) *Equipment from the gear list*, the weapons it carries with their Attack buttons, and its *Innate attacks* (attacks typed in by hand: a monster's claws, a weapon that isn't in the gear list). A non-humanoid just has an *Attacks* section of innate attacks. In the compendium JSON, preset loadouts get catalog gear through `flags.ranger.gearPlan`; the Elite Ranger's rifle and Heart-Antler Kris are built that way. So are the Stick Grenade and the Mediatype's Mauser, which follow the gear list's stats (edit the gear sheet to change them).

**Resolving on enemies and Take damage:** the GM's *Resolve privately* window lists the enemies with a token on the scene (*Enemies in this scene*). Picking one works the damage out from its own sheet and puts it there; Undo restores it. The Resolve window's manual creature tracker is still there for anything without a sheet. Every enemy sheet also has a *Take damage* button, the same prompt characters use (`module/take-damage.mjs`).

**Endure and Critical Condition:** all in `module/endure.mjs`. At 0 HP or below the character sheet turns red and shows *Endure or Collapse*. Endure heals half Max HP (rounded up) and adds a Wound; it isn't offered at −Max HP or lower, or once in Critical Condition. Collapse sets `system.critical`; the button becomes *Cling to Life*, a Body check, made at the start of each of the character's turns, against DC `8 + 2 × Wounds` (`clingDC`): under the DC adds a Wound, 20 or more lets the player crawl or keep it together (+1 on the next Cling to Life, `system.critBonus`). A Wound past Max Wounds sets `system.dead`. Bringing HP above 0 by hand clears `critical`, and clears `dead` too (so does dropping Wounds under the maximum); that is the `preUpdateActor` hook in `ranger.mjs`. The 💀 beside the Wound chunks shows once they are full.

**Vehicle actors:** *Create Actor → Vehicle* makes a standalone vehicle (`module/data/actor-vehicle.mjs`, sheet in `module/sheets/vehicle-sheet.mjs`, `templates/actor/vehicle-sheet.hbs`). It has the same numbers and rules as a vehicle on a character's Vehicles tab: Speed, Armor Rating, Tags (Reinforced), Armor HP in Light / Medium / Severe chunks, complications and Take damage (`module/vehicles.mjs` has the rules). *Load from catalog* fills it from any vehicle in the gear list (`vehicleSystemFromCatalog`); or just type your own values. Typing a *Total Armor HP* spreads it over the chunks.

**Hitting vehicles:** vehicles on the scene (and vehicle actors without a token) are choices in an NPC attack's target list, and in the GM's Resolve window. *Apply Damage* and Resolve put the hits on the vehicle's armor chunks with the vehicle rules (Anti-Armor doubles damage, Pen is added, Reinforced ignores hits that don't beat its Armor Rating) and post the usual card with the *Roll d4* complication buttons. A vehicle has no Evasion, so attacks against it roll against 10 (`evasionOf` in `module/npc-attack.mjs`). Applying to a vehicle has no Undo.

**Unspent points:** a small orange "!" next to *Level up* lists unspent Attribute, Skill and Certification points on hover (`unspentPoints` in `module/rules.mjs`; the budgets are the same ones the Attributes and Skills headings show). It disappears when nothing is left to spend.

**Certifications:** `data/certifications.json` is the library, parsed from the Certifications document (combat tiers 1 to 3, plus the civil ones). Each entry has `name, tier, section ("combat" or "civil"), cost, requires, action, limit, text`. To change the library, edit that file (tier 1 certs that the document gave no cost for, Shotgun Master and Hunter, are set to cost 2 by hand). Characters get *Add from library* (a window like the gear library) or *Add custom*; each certification becomes an item (`type: "certification"`) whose text, cost, action, limit and requirements can be edited from its ⋮ menu (*Edit text and details*). *Show* posts its text to chat. A "Used" box appears when it has a limit (Once per Day...); *Reset uses* clears them all. The library lists only certifications the character qualifies for by Ability, Skill, weapon skill, level and prerequisite certifications; *Ignore requirements* lists everything. Weapon types in the text (shotguns only...) are not checked. The requirement reader is `parseRequirements` in `module/certs.mjs`; it ignores parts it can't read so they never block. Civil certifications are work in progress: they have their own section and their own points, one civil point per 3 levels (`civilPointsForLevel` in `module/rules.mjs`, field `system.civilPoints`), and cost 1 point each unless edited. The attack window shows a "Certifications that may apply" line with the text on hover: a rough match on the weapon type and attack words in each certification's text (`certsForAttack`), a reminder only.

**Certification automation status** (tick off here when one is automated; the library has 109 entries):

- *Automated (the sheet applies them):*
  - Cross Training I and II (`crossTrainingLevel`, `module/rules.mjs`; Third role button and a "!" hover on affected weapon skills).
  - Flat stat bonuses (`CERT_STATS` in `module/modifiers.mjs`, summed with gear modifiers in `prepareDerivedData`, listed in the stat hovers): Pack Mule I (+10 Max Load) and II (+15), Lightning Reflexes (+4 Initiative), Precognition (+2 Initiative; the ambush roll is manual), Swift Advance (+1 Advance).
  - Worn armor and shield (`CERT_WORN`, applied in `armorUpdate` / `shieldUpdate` in `module/equip.mjs`, re-worked by a hook in `ranger.mjs` when the certification is added or removed): Armor Improvements (+2 Armor HP, +1 Armor Rating on your own armor; the squad part is manual), Shield Harmonics I (+1 shield mitigation) and II (+2; the ally part is manual).
  - Melee Expert (`meleeExpert` in `deriveStats`: melee penetration bonus equals Body) and Exotic Deadliness (`d.exoticCrit`: +1 crit range with exotic weapons, with a note on the attack).
  - Tiers add up (Pack Mule I + II = +25, Shield Harmonics I + II = +3) unless the text says it replaces another. To make a tier replace another, give both the same `series` in the tables.
- *Reminder only (attack window, "Certifications that may apply", text on hover, nothing applied):* `certsForAttack` in `module/certs.mjs` matches any owned, non-civil, non-Command, not-yet-automated certification whose name or text has an attack word (attack, aim, crit, hit, damage, fire, shoot, recoil, accuracy, penetration, auto value, full action). If the text names weapon types (shotgun, longarm, melee, exotic, ordnance, heavy, carbine, pistol/sidearm) it only shows for matching weapons. Today that is: Accuracy By Volume, Aim Drills I, Ambidextrous I, Assassinate, Brace I, Crit Master I and II, Cowboy I and III, Cowboy Stride, Cleave I, Dodge Roll, Double Tap, Dual Wield I, Exotic Swiftness, Exotic Channeler, Wyrd Visions, Flurry, Heavy Advance, Heavy Brace, Lethal Start, Marksman, Parry I and II, Retaliation Blast, Rush, Sharpshooter I and II, Shotgunner's Charge, Shotgunner's Advance, Shotgun Surgeon, Shotgun Master, CQC Specialist, Suppressing Fire I and II, Thin the Crowd, Weaver Stance, Bayonet Training, Execution, Pistoleer, Predator, Reap, Sniper I and II, Titan I and II, Infantry Training III, Stripping Attack, Hunter, Weapon Master, Bullet Time III.
- *Text only (no reminder, no effect):* Bullet Time I and II, Close Distance, all Commands, Grenadier I to III, Infantry Training I and II, Knife Fighter, Moving Equip, Shell-Swap, Trapper, Wyrd Shot, Cowboy II, Hardened Nerves, Hotswap, and every civil certification (Ammo Production, Healthy, Haggle, Lucky and the rest). Next easiest: Infantry Training I and II (Unwieldy reduction), Titan I (melee pen bonus on melee damage), and the aim-dependent ones (Sharpshooter, Brace, Crit Master) with a checkbox in the attack window.
- To automate one: flat stat bonuses go through the modifier system in `module/modifiers.mjs` (it already handles `maxLoad`, `speed`, `initiative`, `advance` for gear); roll changes go in `computeModifiers` in `module/attack.mjs`, keyed by the cert's `ref` (`cert:<name>`).

**Load chips:** next to the Load number in the header, a yellow *Over Encumbered* chip when Load is over the max and a red *Immobilized* chip at double the max; hover shows the rules (`loadAlert` in `module/rules.mjs` holds the text). Over max Load the derived Speed is halved (round down) and Advance follows it; at double max both are 0 (`loadMovement` in `module/rules.mjs`). Yellow "!" hovers appear on Initiative, Move / advance, Attributes, Stealth and Athletics; initiative order and check disadvantage are reminders only, not applied automatically.

**Backpack dropped:** a checkbox on the *Backpack & gear* tab (`system.backpackDropped`). While ticked, the Load of the *Backpack and misc. gear* items (gear and MTs) is not counted (`derived.droppedLoad` shows how much), so the Load number, chips and `overloaded` all use the reduced figure. A small yellow warning next to Load says the backpack is dropped. Weapons, armor, shields and ammo still count.

**Stat hovers:** hovering a stat in *Calculated stats* shows its formula, each contribution (base, attribute, manual bonus, max level, powered armor, Load penalty) and the total. The text comes from `statBreakdown` in `module/rules.mjs`; when you change a formula in `deriveStats` (or `loadMovement`), change it there too. The tests check that the lines add up to the total.

**Equipment modifiers (Support Frame, Hullplate, backpacks):** armor and gear/MT items have *Advanced modifiers…* in their ⋮ menu: numbers for Max Wounds, Max HP, Evasion, Initiative, Speed, Advance and Max Load that apply only while the item is equipped (`system.modifiers`, `module/modifiers.mjs`, dialog in `module/apps/modifiers-dialog.mjs`). Armor is equipped as before. Gear and MTs get an *Equip* button once they have modifiers or a slot. A slot (`system.modSlot`: backpack or frame) allows one equipped item at a time: equipping another takes the first off. "Load is 0 while equipped" (`zeroLoadEquipped`) is for the Support Frame. The stat hovers name each item that changes a stat. Library items come pre-set from `SEEDS` in `module/modifiers.mjs` (AtlantTech Support Frame, WETWORX Ergonomic Backpack, Hullplate Armor); add more there. Items already on a character don't get seeds: set them with Advanced modifiers. Not automated: the Chentu TankPlus Frame (Powered tag and Speed 2 while active) and "not usable with Suit armor or other frames" beyond the one-frame rule.

**Clumsy flags:** while armor with the Clumsy tag is equipped (`wornWithTag` in `module/equip.mjs`), a yellow "!" with the tag's rules text appears next to Agility, Stealth and Athletics (`CLUMSY_SKILLS`). A reminder only: checks are not changed automatically.

**Suppress alerts:** the Debug settings window (per character, stored with the other debug flags) has *Suppress alerts* switches: Load alerts (Over Encumbered / Immobilized chips, their ! hovers, the backpack-dropped warning), Clumsy alerts, and the Level up alert (the unspent points "!"). They hide the alerts only; Speed and Advance still change with Load. Add new kinds in `debugOf` (`module/attack-roll.mjs`) and `module/apps/debug-dialog.mjs`.

**Armor modifiers come from its tags:** numbers in an armor's tags ("-2 Speed", "-5 Init", "-2 Init.") count automatically while it is equipped, with no setup, for new and existing armor (`tagModifiers` in `module/modifiers.mjs`). A number set in *Advanced modifiers* replaces the tag's number for that stat (so nothing is counted twice). Recognized tags are hidden from the tag list because the modifier chip already shows them. Gear and MTs are not read from their text: set them by hand, or add them to `SEEDS`. Rigs have their own slot (the OBJEKO Support Rig: Max Load +2).

**Ponchos (`module/poncho.mjs`):** only one poncho can be worn at a time (any armor named "...Poncho"; the Armor Rating-less ones are accessories worn over the main armor). *Spallgard Poncho:* its Deflect 3 is read from its tags like any worn armor, and Deflect never stacks (the best worn value is used). *Blast Poncho:* while worn and not spent, an Explosive hit whose Pen does not beat the Armor Rating still damages armor but does no HP damage (`blastPoncho` on the damage target, `resolveHit` in `module/damage.mjs`); afterwards it is marked **Spent** (Single Use) and stops working until repaired from its ⋮ menu (*Repair (clear Spent)*). Applied wherever a character takes damage (Take damage, and hits applied from an attack card). Undoing a Take damage card does not un-spend the poncho: repair it by hand. Not done: the Aramid Poncho's +4 to resist incendiary weapons (there is no incendiary concept in the rules code yet).

**Column widths:** in the gear library a multi-profile weapon's cell (profiles separated by a line of dashes in the catalog) is split into one line per profile with a thin rule between (`splitProfiles` in `module/apps/library.mjs`), so the dashes no longer widen the columns. Certification Action and Limit are on separate lines so the text column gets the room.

**Compact tables:** in the gear library, Name and Standard Ammo wrap (about 15 characters wide), tag chips are smaller and the tag column is capped, so a weapon's stats fit on screen. Certification requirements show one per line, with "of 2 or Higher" written as "2+" (`requirementLines` in `module/certs.mjs`, display only; the data is unchanged).

**Shop hints:** in a shop, a row costing more than the character's cash turns its Buy button and cost red (`markAffordable` in `module/apps/library.mjs`, re-run after each purchase). The weapon libraries have a "Show recommended" checkbox that keeps only weapons using a weapon skill the character has at least 1 in (`weaponSkillKeys` in `module/gear/weapon.mjs`, from the catalog Type and the Melee tag; weapons with no known skill are hidden while it is ticked).

**Cross Training:** `crossTrainingLevel` (module/rules.mjs) reads the Cross Training I / II certifications. With I, the secondary weapon skill equals the main one. With II, a Third role button appears on the Weapon skills table (`system.weapons.third`) and that skill is a main skill too. Skills it changed get a yellow "!" with a hover note (`derived.weaponNotes`). Manual weapon leveling ignores it. The library hides the Condition column, and a shop shows each item's cost under its Buy button in place of the Cost column.

**Multi-profile weapons in the library:** any non-description cell whose catalog value has several lines (LeMont's two ammo types, Auto, Capacity, Damage, Penetration, tags) is shown one profile per line with a thin rule between. Descriptions keep their own line breaks.

**Saved library filters:** the rarity cap, Show recommended and Prioritize owned weapons are saved on the Foundry user, separately for each character sheet (`module/library-prefs.mjs`, user flag `ranger.libraryPrefs.<actor id>`). The rarity cap starts at 4. The old browser-only `maxRarity` setting is gone.

**Weapons on the overview:** each weapon on the Weapons tab has a "Show on overview" checkbox (`system.onOverview`). Pinned weapons (and the other profiles of a pinned multi-profile weapon, see `module/overview-weapons.mjs`) appear in a collapsible "Weapons" section above Quick rolls (open by default; the open state is remembered while the sheet is open). Each row has Attack, Reload and Show (the stats go to chat as a card, `module/weapon-card.mjs`); the ⋮ menu of any weapon also has "Show in chat". Rounds can be edited from the overview.

**Ablative shields:** a shield with an `Ablative X` tag gives X chunks of shield ablative (`system.health.shieldAblative`, a "Shield ablative" bar on the overview). It takes hits before the shield's health, one use per hit or two if the damage is over 12, and nothing gets past it. Mitigation applies first (a hit fully absorbed by mitigation uses nothing). Remembered when the shield is taken off (`usesLeft`) like armor ablative. NPC sheets do not edit shield ablative yet. The Ablative tag hover now shows the real rules text (a tag listed again as "*See armor tag" no longer hides it).

**NPC ablative:** armor ablative was already on NPC loadouts. Loadouts now also have "Shield ablative" (`shieldAblative`), which fills `system.health.shieldAblative` (a "Shield ablative" bar on the NPC sheet, restored by Restore). A shield item with an Ablative tag in an NPC's loadout fills it too. The quick Resolve dialog has "Ablative uses" under the shield's Advanced options.

**Bar order and colors:** damage goes through shield ablative, shield HP, armor ablative, armor HP, then HP, and the overview bars are in that order. Shield ablative chunks are blue; armor HP and armor ablative chunks are orange (NPC bars match).

**NPC attack with no target:** the card gets a GM-only "Assign target" button (`assignNpcTarget` in `module/npc-attack.mjs`). The GM picks who it hit (the usual scene/other list); the card then gets its Apply Damage button and a note that the hits were rolled against Evasion 10. The hits are not re-rolled. The Humanoid checkbox is in the NPC sheet's header. The weapon "Show" card is a compact one (key stats on one wrapping line, tags, description).

**Damage log:** each player character has a collapsible "Damage log" at the bottom of the Notes & economy tab (`module/damage-log.mjs`, actor flag `ranger.damageLog`, capped at 1000 entries). Incoming damage and Undo are tagged by passing `{rangerLog:{kind, source}}` as the update options; the `preUpdateActor` hook in `ranger.mjs` turns that into an entry written in the same update. Manual edits come from the sheet's form submit. Damage dealt by a player is written to the attacker's log by `logOutgoing` (NPC attackers are not logged, since NPCs have no log display). Equip and other automatic updates carry no tag, so they are not logged. Debug has "Purge this damage log" and, for the GM, "Purge all damage logs" (`purgeDamageLogs`).

**Optional rules:** `module/options.mjs`. Three world settings (`ranger.simpleAmmo`, `ranger.simpleLoad`, `ranger.staticDamage`), switched in the Debug window (editable by the GM only). *Static Damage*: `damageRoller` returns the average (halves round up) instead of rolling. *Simple Load*: load is not totalled; the Overweight checkbox (header and Backpack) applies Over Encumbered and the speed penalty. *Simple Ammo*: standard ammo is never tracked (reload just refills); special ammo is bought once at cost x 50 (`SPECIAL_AMMO_FACTOR`) as a stack with `system.unlimited`, which never runs out; ammo adds no load. `isSpecialAmmo` decides what counts as special (any stat modifier or tag other than "See Weapon").

**No ammo alert:** the alert on a weapon is a button (`openAmmoShop`) that opens the ammo shop with the search box already filled with that ammo class (`initialSearch` in `module/apps/library.mjs`).

**Damage log location (0.49.1):** the log now sits at the bottom of the Notes & economy tab, not the Overview.

**NPC multi-profile weapons:** a weapon with several profiles creates several items at once, and each asked to join the loadout at the same time, so writes overwrote each other (a profile missing, or two blank loadouts). Loadout changes for one NPC now run one after another (`inTurn` in `module/npc-gear.mjs`).

**NPC dual wielding:** humanoid NPCs get a "Dual" checkbox on each gear weapon in the loadout (not Two-Handed or Thrown; two at most; a non-sidearm asks for confirmation) and, with two ticked, a "Dual wield attack" button. It uses the same code as characters (`module/dual-wield.mjs`): one full attack window per weapon with Hands preset (`npcAttack(actor, id, { dual })`). Only weapons in the active loadout count.

**Resolve window:** it lists enemy and vehicle actors with a token on the scene, then "Not in this scene" (every other NPC, vehicle and player character actor, `otherEnemies` in `module/resolve.mjs`), then "Non-actor creatures" (the quick trackers you type defenses for, which have no sheet). A line under the picker explains the difference.

**Advance bonuses:** the Load-adjusted movement now uses the full Advance bonus (gear and certifications), not just the manual one.

**Dual wielding multi-profile weapons:** the Dual wield box is on the weapon (its first profile). When the dual wield attack starts and a ticked weapon has several fire modes (a LeMont's .44 and shotgun), `promptDualProfiles` (`module/apps/dual-dialog.mjs`) asks which fire mode each hand uses: the same one twice, or one of each. The chosen profile is the item that attacks (its own ammo), and the hands penalties are worked out from the chosen modes. `profilesOf` in `module/dual-wield.mjs` finds the modes. Works for characters and humanoid NPCs.

**Dual wield windows inherit:** the second attack window of a dual wield attack starts from the first one's answers (cover, visibility, stealth, crit choice, modifiers, distance, evasion, in melee, advantage/disadvantage, Advanced or moved, and for an NPC the targets and "Don't spend ammo"). Weapon-specific fields (skill, shots, hands) are not copied. `dual.carry` in `module/dual-wield.mjs` holds the first window's result; `preset.inherit` in `module/apps/attack-dialog.mjs` applies it.

**Item cards (0.51.0):** weapons, armor, shields and gear (every inventory section built from `sec.rows` in `ranger-sheet.hbs`) are cards, not table rows. Top line: labelled boxes (Item, Rounds, Qty, Load, Condition, Cost) all on one baseline, then the action buttons in two columns (`.ic-actions`; Equip, Resolve, Repair, Fit and Dual Wield Attack span both), then the ⋮ and ↗ buttons in their own column (`.ic-menu`). The ✕ button is gone: "Remove…" is the last entry of the ⋮ menu. Under that: a line of chips and checkboxes plus ammo status (`.ic-meta`), then the stats (`dl.statstrip`: big boxed numbers; Rarity, Type and Condition are `minor` and long values `wide`, set in `statRows`), tags and description, and the Note box at the bottom. "Hide item stats" hides the stats block but not the Note. The Ammo and Vehicles tables are unchanged. Cash is no longer in the stats bar; the Cash button under the name is larger.

**Item layout changes (0.52.0):** cards have a minimum width (720px) and sit in a `.scroll` box, so a narrow window scrolls sideways instead of wrapping fields onto new lines; the sheet opens at 1040px wide. The top line is a grid (`.ic-main`: name, fields, buttons, menu). Ammo stacks and vehicles use the same card (`.ammo-card`, `.vehicle`). There is no Note box: "Add note…" / "Edit note…" in the ⋮ menu (`promptNote`, `module/apps/note-dialog.mjs`), and a set note shows as a line on the card. Every card's ✕ is gone; "Remove…" is in its ⋮ menu. The Debug settings button is now at the very bottom of Notes & economy, under the damage log.

**Weapon card top strip (0.52.1):** the "No ammo" alert and the "Show on overview" box (`.pin-box`) now sit in `.ic-top` rows above the Item line, instead of in the chips row below. A default weapon Condition (0 or blank) is no longer shown in the stat strip (`statRows`); the live Condition field is still on the card.

**Rendering cleanup (0.52.2):** `gearContext(actor, catalog, {simpleAmmo})` in `module/gear/display.mjs` builds the shared context for `gearRow` once per render (item list, ammo classes, memoised ammo totals per class, dual wield count); the sheet no longer rebuilds it per row. `gearRow` also calls `weaponInfo` once per weapon. Every "all fire modes of this weapon" lookup in the sheet uses `groupOfItem(actor, item)` from `module/shop.mjs`. No behaviour change.

**Weapon card placement fix (0.52.3):** the "No ammo" alert (`.ic-alert`) sits above the Rounds field, the Show on overview box (`.ic-pin`) above Item, and the loaded ammo name (`.ic-ammo`) under Rounds. They are grid items of `.ic-main` placed by row (row 1 above, row 2 the main line, row 3 below) inside zero-width wrappers (`.ic-over`), so a long label never stretches the column. This replaces the 0.52.1 `.ic-top` strips.

(0.52.4: the loaded-ammo chip was accidentally placed just outside `.ic-main` in 0.52.3; it is now inside the grid, under Rounds. A test checks the three elements sit inside `.ic-main`.)

**Weapon card, chips row (0.52.5):** the cards are now one 4-column grid and `.ic-main` / `.ic-meta` use `subgrid`, so their columns line up. The "No ammo" alert and the loaded-ammo chip live in `.ic-meta-right` (column 2 onward, under the Rounds field) on the same row as Well maintained / Dual wield (`.ic-meta-left`), instead of rows of their own. The Show on overview box (`.ic-pin`) stays above Item. Browsers without subgrid fall back to the flex layout.

**Weapon card warning (0.52.6):** in the chips row the loaded-ammo chip now comes first (under Rounds) and the "no ammo" warning is a small round "!" (`.ammo-bang`) after it; hovering shows the same text and clicking still opens the shop for that ammo. The Show on overview box has tighter padding and spacing. The pinned weapons on the Overview tab use the same "!" (0.52.7).

**Visual polish (0.53.0):** checked in the live Foundry page with Claude in Chrome. Stat labels lose their black text-shadow; checkboxes and selects use the light native look (`color-scheme: light` on the sheet, accent colour `--pine`); the item line aligns to the top of its row so it sits close to the Show on overview box; the vehicle Tags field is wider; the tab strip wraps in narrow windows. CSS only. The Debug window's checkboxes are outside the sheet and still use Foundry's dark look.

**Gear card spacing (0.53.1):** the card is `.item-card.gear-card`; `.ic-main` and `.ic-meta` use `display: contents`, so their children are items of the card's own 4-column grid. The Attack/Reload/Mods/Unload buttons and the ⋮ column span the main line and the chips row (`grid-row: 2 / span 2`), which removes the empty gaps. The loaded-ammo chip and the "!" warning live in the Rounds field (`.rounds-fld > .rounds-ammo`), centred under it, the "!" hanging off the chip's right side. `.ammo-bang` has `min-height: 0` and `aspect-ratio: 1` (a global button rule had stretched it to 28px tall). Replaces the 0.52.5 `ic-meta-right` layout.

**Armor / gear spacing and certification cells (0.53.2):** non-weapon cards no longer show the "Armor" / "Gear" hint, so their chips row is empty and hidden (`.ic-meta-left:not(:has(*))`), and the card closes up. The ⋮ / ↗ buttons are 22px tall (Foundry's `button.icon` sets `flex: 0 0 var(--button-size)`, which made them 32px in a column). `.ic-detail` and `.ic-note` have fixed grid rows so they stay below the chips row. In the certification tables, Cost, Used and the Show button are centred (`c-center`, `c-mid`, `c-btns`), with the ⋮ to the right of Show. The stale 0.52.5 `ic-meta-right` / `has-right` CSS is removed.
