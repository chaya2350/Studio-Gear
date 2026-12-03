const { normalizeTrackSpecialization } = require('./track-schedule');

// התמחויות שאינן מסלול אבל המערכת מסתמכת עליהן (למשל זמינות קודש במערכת השעות)
const EXTRA_SPECIALIZATIONS = ['קודש', 'רכזת קודש', 'רכזת חינוכית', 'מזכירה'];
const EXTRA_ALIASES = new Map([['רכזתחנוכית', 'רכזת חינוכית']]);

function cleanToken(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function splitSpecializations(value) {
  return [...new Set(String(value ?? '').split(/[;,،]/).map(cleanToken).filter(Boolean))];
}

function initializeSpecializations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS specialization_aliases (
      alias TEXT PRIMARY KEY,
      canonical TEXT NOT NULL
    );
  `);
}

function loadContext(db) {
  const tracks = db.prepare('SELECT id, name, merged_into FROM tracks ORDER BY name COLLATE NOCASE').all();
  const activeById = new Map(tracks.filter(t => t.merged_into == null).map(t => [t.id, t]));
  const trackNames = [...activeById.values()].map(t => t.name);
  const options = [...trackNames, ...EXTRA_SPECIALIZATIONS];
  const optionSet = new Set(options);

  const suggestionKeys = new Map();
  const addSuggestion = (key, canonical) => { if (key && !suggestionKeys.has(key)) suggestionKeys.set(key, canonical); };
  for (const track of tracks) {
    const target = track.merged_into == null ? track : activeById.get(track.merged_into);
    if (target) addSuggestion(normalizeTrackSpecialization(track.name), target.name);
  }
  for (const extra of EXTRA_SPECIALIZATIONS) addSuggestion(normalizeTrackSpecialization(extra), extra);
  for (const [key, canonical] of EXTRA_ALIASES) addSuggestion(key, canonical);

  const aliasMap = new Map(
    db.prepare('SELECT alias, canonical FROM specialization_aliases').all()
      .filter(row => optionSet.has(row.canonical))
      .map(row => [row.alias, row.canonical])
  );
  return { trackNames, extras: EXTRA_SPECIALIZATIONS, options, optionSet, suggestionKeys, aliasMap };
}

function suggestSpecialization(token, ctx) {
  return ctx.aliasMap.get(token)
    || ctx.suggestionKeys.get(normalizeTrackSpecialization(token))
    || null;
}

// mode 'import': אליאסים שמורים מוחלים אוטומטית, ערך לא מזוהה נחשב לא פתור.
// mode 'fix': רק המיפויים שנבחרו מוחלים, ערך אחר נשאר כפי שהוא.
function resolveSpecializationField(raw, ctx, mappings = {}, mode = 'import') {
  const values = [];
  const unknown = [];
  for (const token of splitSpecializations(raw)) {
    let resolved;
    if (ctx.optionSet.has(token)) resolved = token;
    else if (Object.prototype.hasOwnProperty.call(mappings, token)) resolved = mappings[token];
    else if (mode === 'import' && ctx.aliasMap.has(token)) resolved = ctx.aliasMap.get(token);
    else if (mode === 'fix') resolved = token;
    else { unknown.push(token); continue; }
    if (resolved) values.push(resolved);
  }
  return { value: [...new Set(values)].join(', ') || null, unknown };
}

function validateMappings(rawMappings, ctx) {
  if (rawMappings == null || rawMappings === '') return { mappings: {} };
  let parsed = rawMappings;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { return { error: 'מיפוי ההתמחויות אינו תקין' }; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { error: 'מיפוי ההתמחויות אינו תקין' };
  const mappings = {};
  for (const [token, target] of Object.entries(parsed)) {
    const value = cleanToken(target);
    if (value && !ctx.optionSet.has(value)) return { error: `ההתמחות "${value}" אינה ברשימה הקיימת` };
    mappings[cleanToken(token)] = value;
  }
  return { mappings };
}

function saveAliases(db, mappings) {
  const insert = db.prepare(`
    INSERT INTO specialization_aliases (alias, canonical) VALUES (?, ?)
    ON CONFLICT(alias) DO UPDATE SET canonical = excluded.canonical
  `);
  for (const [alias, canonical] of Object.entries(mappings)) {
    if (alias && canonical) insert.run(alias, canonical);
  }
}

// מקבץ ערכי התמחות לא מזוהים מרשימת {name, specialization}
function collectUnknown(entries, ctx, mappings = {}, mode = 'import') {
  const groups = new Map();
  for (const { name, specialization } of entries) {
    for (const token of splitSpecializations(specialization)) {
      if (ctx.optionSet.has(token) || Object.prototype.hasOwnProperty.call(mappings, token)) continue;
      if (mode === 'import' && ctx.aliasMap.has(token)) continue;
      if (!groups.has(token)) groups.set(token, { value: token, suggestion: suggestSpecialization(token, ctx), teachers: [] });
      groups.get(token).teachers.push(name);
    }
  }
  return [...groups.values()]
    .map(group => ({ ...group, count: group.teachers.length, teachers: group.teachers.slice(0, 8) }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'he'));
}

function registerTeacherSpecializationRoutes(app, db) {
  initializeSpecializations(db);

  app.get('/api/teachers/specialization-options', (_req, res) => {
    const ctx = loadContext(db);
    res.json({ tracks: ctx.trackNames, extras: ctx.extras, options: ctx.options });
  });

  app.get('/api/teachers/specialization-check', (_req, res) => {
    const ctx = loadContext(db);
    const teachers = db.prepare('SELECT name, specialization FROM teachers ORDER BY name COLLATE NOCASE').all();
    res.json({ unknown: collectUnknown(teachers, ctx, {}, 'check'), options: ctx.options });
  });

  app.put('/api/teachers/specialization-fix', (req, res) => {
    const ctx = loadContext(db);
    const checked = validateMappings(req.body?.mappings, ctx);
    if (checked.error) return res.status(400).json({ error: checked.error });
    const { mappings } = checked;

    const update = db.prepare('UPDATE teachers SET specialization = ? WHERE id = ?');
    let updated = 0;
    db.transaction(() => {
      for (const teacher of db.prepare('SELECT id, specialization FROM teachers WHERE specialization IS NOT NULL').all()) {
        const { value } = resolveSpecializationField(teacher.specialization, ctx, mappings, 'fix');
        if (value !== (teacher.specialization || null)) {
          update.run(value, teacher.id);
          updated++;
        }
      }
      saveAliases(db, mappings);
    })();
    res.json({ updated });
  });
}

// בדיקה לפני יצירה/עדכון ידניים: אסור להכניס התמחות חדשה שאינה ברשימה
function validateSpecializationInput(db, raw, currentValue = null) {
  const ctx = loadContext(db);
  const existing = new Set(splitSpecializations(currentValue));
  const invalid = splitSpecializations(raw).filter(token => !ctx.optionSet.has(token) && !existing.has(token));
  if (invalid.length) {
    return { error: `ההתמחות "${invalid[0]}" אינה ברשימה הקיימת. יש לבחור מסלול מהרשימה.` };
  }
  return { value: splitSpecializations(raw).join(', ') || null };
}

module.exports = {
  EXTRA_SPECIALIZATIONS,
  splitSpecializations,
  initializeSpecializations,
  loadContext,
  suggestSpecialization,
  resolveSpecializationField,
  validateMappings,
  saveAliases,
  collectUnknown,
  registerTeacherSpecializationRoutes,
  validateSpecializationInput,
};
