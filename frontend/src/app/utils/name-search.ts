/**
 * חיפוש שם שלא תלוי בסדר המילים: "רחל כהן" ו"כהן רחל" מוצאים את אותה תלמידה.
 * כל מילה בחיפוש צריכה להופיע בשם (גם חלקית).
 */
export function nameMatches(name: string | null | undefined, query: string | null | undefined): boolean {
  const words = String(query ?? '').toLocaleLowerCase('he').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = String(name ?? '').toLocaleLowerCase('he').replace(/\s+/g, ' ');
  return words.every(word => haystack.includes(word));
}
