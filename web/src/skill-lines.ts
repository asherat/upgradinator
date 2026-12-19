const PROFESSIONS_BY_SKILL_LINE: Record<string, string> = { "129": "First Aid", "164": "Blacksmithing", "165": "Leatherworking", "171": "Alchemy", "182": "Herbalism", "185": "Cooking", "186": "Mining", "197": "Tailoring", "202": "Engineering", "333": "Enchanting", "356": "Fishing", "393": "Skinning" };

export function professionOfSkillLine(skillLineId: number): string | null {
  return PROFESSIONS_BY_SKILL_LINE[String(skillLineId)] || null;
}

function hasProfession(name: string): (skillLineId: string) => boolean {
  return function namesProfession(skillLineId: string): boolean {
    return PROFESSIONS_BY_SKILL_LINE[skillLineId] === name;
  };
}

export function skillLineOfProfession(name: string): number | null {
  const skillLineId = Object.keys(PROFESSIONS_BY_SKILL_LINE).find(hasProfession(name));
  if (skillLineId === undefined) {
    return null;
  }
  return Number(skillLineId);
}
