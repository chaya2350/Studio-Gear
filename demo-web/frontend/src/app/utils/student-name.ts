// פירוק שם תלמידה לשם משפחה ושמות פרטיים.
// השם השמור במערכת הוא "משפחה פרטי" (כהן רחל לאה). השדות "שם משפחה" / "שם פרטי"
// מהייבוא מדויקים יותר מהשם המלא, ולכן קודמים לו כשהם קיימים.

type ExtraData = Record<string, unknown> | null | undefined;

function clean(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function studentFamilyName(name: string, extra?: ExtraData): string {
  const full = clean(name);
  const family = clean(extra?.['שם משפחה'] || extra?.['משפחה']);
  if (family) return family;

  const given = clean(extra?.['שם פרטי']);
  if (given && full.startsWith(`${given} `)) return full.slice(given.length).trim();
  if (given && full.endsWith(` ${given}`)) return full.slice(0, -given.length).trim();

  // בלי שדות עזר: לפי הסדר השמור, המילה הראשונה היא שם המשפחה
  return full.split(' ')[0] || full;
}

export function studentGivenNames(name: string, extra?: ExtraData): string {
  const full = clean(name);
  const family = studentFamilyName(full, extra);
  const parts = full.split(' ');
  const familyParts = family.split(' ');
  const familyIndex = parts.findIndex((_, index) =>
    familyParts.every((part, offset) => parts[index + offset] === part)
  );
  if (familyIndex >= 0) {
    parts.splice(familyIndex, familyParts.length);
    return parts.join(' ');
  }
  return clean(extra?.['שם פרטי']);
}

/** order: 'name' → "רחל לאה כהן"; כל ערך אחר → "כהן רחל לאה" */
export function displayStudentName(name: string, extra?: ExtraData, order = 'family'): string {
  const full = clean(name);
  const family = studentFamilyName(full, extra);
  if (!full || !family) return full;
  const given = studentGivenNames(full, extra);
  if (!given) return full;
  return order === 'name' ? `${given} ${family}` : `${family} ${given}`;
}

export function compareByFamilyName(
  a: { name: string; extra_data?: ExtraData },
  b: { name: string; extra_data?: ExtraData },
): number {
  return studentFamilyName(a.name, a.extra_data).localeCompare(studentFamilyName(b.name, b.extra_data), 'he')
    || studentGivenNames(a.name, a.extra_data).localeCompare(studentGivenNames(b.name, b.extra_data), 'he');
}

export function compareByGivenName(
  a: { name: string; extra_data?: ExtraData },
  b: { name: string; extra_data?: ExtraData },
): number {
  return studentGivenNames(a.name, a.extra_data).localeCompare(studentGivenNames(b.name, b.extra_data), 'he')
    || studentFamilyName(a.name, a.extra_data).localeCompare(studentFamilyName(b.name, b.extra_data), 'he');
}
