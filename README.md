# RANGER (Foundry VTT system) v0.1.0

Phase 1: Ranger character sheet. Targets Foundry V14 (verified 14.370).

## Install (manual)
1. Copy this folder to `<FoundryData>/Data/systems/ranger` (the folder name must be `ranger`).
2. Restart Foundry, create a world using the RANGER system, then create an Actor of type Ranger.

## Using the sheet
- Click an attribute or skill name to roll 3d6 + mod. Click a weapon skill to roll 1d20 + skill.
- Every roll opens a prompt for a modifier and an advantage / disadvantage toggle. Commerce, Charm, Empathy and Intimidate add your Presence automatically.
- Initiative is a score (Agility + Wits + bonuses, Agility breaks ties), not a roll.
- Add certifications on the Certifications tab. Item load counts toward the Load readout.

## Install via manifest
1. Push this folder to a public GitHub repo (files at the repo root).
2. Replace `YOUR_USER/YOUR_REPO` in `system.json`.
3. Create a GitHub Release tagged like `v0.1.0`. The Action attaches `system.json` and `system.zip`.
4. In Foundry: Setup > Game Systems > Install System, paste:
   `https://github.com/YOUR_USER/YOUR_REPO/releases/latest/download/system.json`

## Reloading
Every firearm row has a **Reload** button (a Half Action in the rules). It refills the weapon to capacity, or restores only X rounds for **Partial Reload X** weapons. **Long Reload X** weapons ask how many Reload actions you are spending and compare the running total to X. Progress shows on the weapon row and in a banner under the vitals until the weapon is loaded, and the weapon can't fire while it's mid-reload.

## Ammo
Reloading draws rounds from your ammo stacks (Weapons & ammo tab), matched by ammo class: a 12 Gauge shotgun uses any 12 Gauge stack. If you have more than one compatible stack, Reload asks which to load; switching types puts the rounds in the weapon back on their stack first. **Unload** does the same without reloading. The loaded type shows under the rounds, and its changes (Accuracy, Recoil, Range, Damage, Penetration, and tags added or removed) apply to attacks. Custom stacks are matched by name, so call yours like `9x19mm (My load)`. Weapons with no real ammo class (grenades, batteries, mines) still just refill.

Attack cards show how each damage number was rolled (dice, modifiers, ammo, crits). Weapons already loaded keep working; they only need a stack when you reload.

## Resolving attacks (GM)
Attack cards show a **Resolve privately (GM)** button that only the GM can see. It asks for a creature (name optional) and its Shield, Armor (amount, Armor Rating, Resist) and HP. Blank fields count as 0. The **Advanced** checkboxes add Shield Mitigation and HP Resist. Damage is applied Shield, then Armor, then HP, following the Combat Actions rules, and the report is whispered to GMs. Creatures are saved until marked defeated, and the Resolve dialog lists every creature that isn't defeated yet.

Tags applied automatically: Anti-Personnel (double damage to HP), Anti-Armor (double to armor), Flame and "ignore armor" crits (skip armor), Rupture, Shallow. Shock, Knockback, Incendiary, Explosive and similar effects are listed on the report to resolve by hand. Marking a creature defeated posts a GM-only **Announce defeat** box; clicking it tells the players.

Assumption: **HP Resist** has no entry in the rules text, so it is applied as a flat reduction to the HP damage of each hit.

## Editing the rules and data by hand
See [docs/EDITING.md](docs/EDITING.md) for where the catalog, tags, skills, level-up logic and formulas live.

## Taking damage
The **Take damage** button in the Health section asks for Hits, Damage (each hit) and Penetration, plus the common tags: Anti-Personnel, Anti-Armor, Disrupting, Rupture, Flame, Explosive (with a box for a passed Agility check, which halves the damage) and Melee (ignores shields). It previews the result, then applies it to your Shield, Armor and HP and posts a card, to you and the GM only, showing how each hit was dealt. The card has an **Undo** button (it refuses if you've edited the sheet since). Damage follows Shield, then Armor, then HP; Disrupting doubles shield damage, and Explosive hits armor and HP together. Not modelled yet: Suit armor changing how Flame and Explosive bypass armor.
