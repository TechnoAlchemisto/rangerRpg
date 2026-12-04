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
Every firearm row has a **Reload** button (a Half Action in the rules). It refills the weapon to capacity, or restores only X rounds for **Partial Reload X** weapons. **Long Reload X** weapons ask how many Reload actions you are spending and compare the running total to X. Progress shows on the weapon row and in a banner under the vitals until the weapon is loaded, and the weapon can't fire while it's mid-reload. Reloading does not yet draw from your ammo stacks.

## Resolving attacks (GM)
Attack cards show a **Resolve privately (GM)** button that only the GM can see. It asks for a creature (name optional) and its Shield, Armor (amount, Armor Rating, Resist) and HP. Blank fields count as 0. The **Advanced** checkboxes add Shield Mitigation and HP Resist. Damage is applied Shield, then Armor, then HP, following the Combat Actions rules, and the report is whispered to GMs. Creatures are saved until marked defeated, and the Resolve dialog lists every creature that isn't defeated yet.

Tags applied automatically: Anti-Personnel (double damage to HP), Anti-Armor (double to armor), Flame and "ignore armor" crits (skip armor), Rupture, Shallow. Shock, Knockback, Incendiary, Explosive and similar effects are listed on the report to resolve by hand.

Assumption: **HP Resist** has no entry in the rules text, so it is applied as a flat reduction to the HP damage of each hit.
