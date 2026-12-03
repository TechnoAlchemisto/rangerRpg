/** Static rules data for the RANGER system. Mirrors the web character sheet. */
export const RANGER = {
  maxLevel: 10,
  attributes: { agi: "Agility", body: "Body", ego: "Ego", wits: "Wits" },
  skills: {
    athletics: { label: "Athletics" },
    armorer: { label: "Armorer" },
    commerce: { label: "Commerce", note: "+Pres, +Rep" },
    charm: { label: "Charm" },
    empathy: { label: "Empathy", note: "+Pres, +Rep" },
    engineering: { label: "Engineering", note: "+Pres" },
    intimidate: { label: "Intimidate" },
    investigate: { label: "Investigate", note: "+Pres" },
    knowledgeCommunications: { label: "Knowledge (Communications)" },
    knowledgeParkCulture: { label: "Knowledge (Park Culture)" },
    knowledgeCosmopolitan: { label: "Knowledge (Cosmopolitan)" },
    knowledgeEmpties: { label: "Knowledge (Empties)" },
    knowledgeSurvival: { label: "Knowledge (Survival)" },
    knowledgeUnnatural: { label: "Knowledge (Unnatural)" },
    medicine: { label: "Medicine" },
    operateVehicle: { label: "Operate Vehicle" },
    stealth: { label: "Stealth" },
    tactics: { label: "Tactics" }
  },
  weaponSkills: {
    carbine: { label: "Weapons (Carbine)" },
    exotic: { label: "Weapons (Exotic)" },
    heavy: { label: "Weapons (Heavy)" },
    longarm: { label: "Weapons (Longarm)" },
    melee: { label: "Weapons (Melee)" },
    ordnance: { label: "Weapons (Ordnance)" },
    pistols: { label: "Weapons (Pistols)" },
    shotgun: { label: "Weapons (Shotgun)" }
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
