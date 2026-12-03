/** Static rules data for the RANGER system. Mirrors the web character sheet. */
export const RANGER = {
  maxLevel: 10,
  attributes: { agi: "Agility", body: "Body", ego: "Ego", wits: "Wits" },
  skills: {
    athletics: { label: "Athletics", desc: "Acts of athleticism, lifting objects, running long distances, technical climbing, etc." },
    armorer: { label: "Armorer", desc: "Assembling, disassembling, modifying and repairing armor and weapons." },
    commerce: { label: "Commerce", note: "+Pres, +Rep", desc: "Trading, bartering, and navigation of general bureaucracy. Modifies Procurement rolls." },
    charm: { label: "Charm", desc: "Get people to do what you want through kindness, appealing to their good side, deception, oration etc." },
    empathy: { label: "Empathy", note: "+Pres, +Rep", desc: "Gain insight into an individual’s desires, judge their honesty and intentions." },
    engineering: { label: "Engineering", note: "+Pres", desc: "Modifying, disassembling, and repairing automobiles, engines, shields and other mechanical objects besides computers and weaponry." },
    intimidate: { label: "Intimidate", desc: "Get people to do what you want by leveraging threats of violence, blackmail, or other repercussions." },
    investigate: { label: "Investigate", note: "+Pres", desc: "Interrogate your surroundings, look for clues. Investigation requires more specific prompts than a Wits roll to notice more general things." },
    knowledgeCommunications: { label: "Knowledge (Communications)", desc: "Working with digital architectures, hacking, tampering with computers and security systems. Knowledge regarding digital and radio communication, various methods of communication, and general Signal Intelligence." },
    knowledgeParkCulture: { label: "Knowledge (Park Culture)", desc: "Knowledge of settlements, political standings, cults, reputations, and landmarks in the Park." },
    knowledgeCosmopolitan: { label: "Knowledge (Cosmopolitan)", desc: "Assorted knowledge of countries, factions, and how they relate to the park. Grants broad, basic language proficiency at different levels. (See: Skills in Depth)" },
    knowledgeEmpties: { label: "Knowledge (Empties)", desc: "The ability to identify Empties, their properties, as well as make an estimate of their current value." },
    knowledgeSurvival: { label: "Knowledge (Survival)", desc: "Knowledge of Flora and Fauna in the Park, including general knowledge of common Mutants. Knowledge of Geography, how to forage and survive in hostile climates. Aids in disguising camps, camouflage, and scavenging for food and supplies regardless of biome. Helps locate hidden caches as well as ideal camping locations." },
    knowledgeUnnatural: { label: "Knowledge (Unnatural)", desc: "Knowledge of anomalies, strange happenings, and common and rare mutants in the Park." },
    medicine: { label: "Medicine", desc: "Knowledge in mending the body, identifying pharmaceutical and surgical equipment. Allows you to better use medical supplies." },
    operateVehicle: { label: "Operate Vehicle", desc: "Piloting helicopters, airplanes. Driving cars, tanks, boats etc." },
    stealth: { label: "Stealth", desc: "Your ability to do things silently, to sneak, skulk, pick locks, etc." },
    tactics: { label: "Tactics", desc: "Your capability to understand the structure of combat situations and make plans of attack. Grants access to certain command certifications. Can be used to determine the success of NPC combatants if they are deployed without direct oversight." }
  },
  weaponSkills: {
    carbine: { label: "Weapons (Carbine)", desc: "Proficiency with assault rifles, carbines, sub-machine guns, and other mid-sized automatics." },
    exotic: { label: "Weapons (Exotic)", desc: "Determines proficiency with bows, throwing knives / axes, strange weaponry, and black powder weapons." },
    heavy: { label: "Weapons (Heavy)", desc: "Proficiency with machine guns, mounted weapons, flamethrowers, and other heavy weaponry." },
    longarm: { label: "Weapons (Longarm)", desc: "Proficiency with DMRs, Sniper Rifles, and other long guns." },
    melee: { label: "Weapons (Melee)", desc: "Determines proficiency with all melee weapons (fists, swords, clubs, stun batons, bayonets, knives etc)" },
    ordnance: { label: "Weapons (Ordnance)", desc: "Proficiency with ordnance weapons such as mortars, rocket launchers, hand grenades, grenade launchers, artillery, etc." },
    pistols: { label: "Weapons (Pistols)", desc: "Proficiency with pistols." },
    shotgun: { label: "Weapons (Shotgun)", desc: "Proficiency with shotguns." }
  },
  luckUses: [
    "Ignore penalties from an injury",
    "Reroll one of your missed attacks",
    "Reroll a damage roll",
    "Regain 6 HP",
    "Nullify a critical hit on you"
  ],
  bonusStats: {
    maxWounds: "Max Wounds", maxHP: "Max HP", evasion: "Evasion", initiative: "Initiative",
    speed: "Speed", advance: "Advance", maxLoad: "Max Load"
  }
};
