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
