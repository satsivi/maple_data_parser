// Quanah Mission Tracker — pure logic, no DOM.
//
// A mission's checked state is just its id living in a Set. Every function
// here takes the current Set and returns a NEW Set rather than mutating, so
// the caller can keep the old one on an undo stack for free.
//
// Data shape is MISSIONS from maple-constants/missions.json: each category is
// either a flat `missions` list or (bosses only) a `bosses` list whose
// `missions` are that boss's difficulties ordered easiest → hardest.

/** Flat list of every mission across all categories, each tagged with its
 * category key/type (and boss name, for boss difficulties). */
export function flattenMissions(missionsData) {
  const out = [];
  for (const cat of missionsData.categories) {
    if (cat.bosses) {
      for (const boss of cat.bosses) {
        boss.missions.forEach((m, i) => out.push({ ...m, category: cat.key, type: cat.type, boss: boss.name, tier: i }));
      }
    } else {
      cat.missions.forEach((m) => out.push({ ...m, category: cat.key, type: cat.type }));
    }
  }
  return out;
}

/** Ordered mission lists where reaching one implies reaching everything before
 * it: each boss's difficulties, plus any flat category flagged `cascade`
 * (Inspector Level, Battlesim — floor 50 can't be cleared without 5..45). */
function cascadeChains(missionsData) {
  const chains = [];
  for (const cat of missionsData.categories) {
    if (cat.bosses) cat.bosses.forEach((boss) => chains.push(boss.missions));
    else if (cat.cascade) chains.push(cat.missions);
  }
  return chains;
}

/** Toggles one mission. Within a cascade chain, checking one also checks every
 * earlier mission, and unchecking one also unchecks every later mission (no
 * Normal means no Hard). Star Force never cascades — each is checked on its
 * own (starring a 17★ item straight to 18★ skips every lower star mission). */
export function toggleMission(checked, missionsData, id) {
  const next = new Set(checked);
  const turningOn = !next.has(id);
  if (turningOn) next.add(id);
  else next.delete(id);
  for (const chain of cascadeChains(missionsData)) {
    const idx = chain.findIndex((m) => m.id === id);
    if (idx < 0) continue;
    if (turningOn) chain.slice(0, idx).forEach((m) => next.add(m.id));
    else chain.slice(idx + 1).forEach((m) => next.delete(m.id));
  }
  return next;
}

/** Unchecks every mission in a `round`-type category, keeping permanent ones. */
export function clearRoundMissions(checked, missionsData) {
  const roundIds = new Set(flattenMissions(missionsData).filter((m) => m.type === "round").map((m) => m.id));
  return new Set([...checked].filter((id) => !roundIds.has(id)));
}

/** Total score, checked count, and per-category subtotals. Ids that no longer
 * exist in the data (e.g. a stale preset) are ignored. */
export function summarizeMissions(checked, missionsData) {
  const all = flattenMissions(missionsData);
  const byCategory = {};
  let points = 0;
  let count = 0;
  for (const m of all) {
    const c = (byCategory[m.category] ||= { points: 0, count: 0, total: 0, maxPoints: 0 });
    c.total++;
    c.maxPoints += m.score;
    if (!checked.has(m.id)) continue;
    c.points += m.score;
    c.count++;
    points += m.score;
    count++;
  }
  return { points, count, total: all.length, byCategory };
}

/** Highest dimensional grade reached at `points`, plus the next grade (null at max). */
export function dimensionalGrade(points, missionsData) {
  const grades = [...missionsData.grades].sort((a, b) => a.points - b.points);
  let current = grades[0];
  for (const g of grades) if (points >= g.points) current = g;
  const next = grades.find((g) => g.points > current.points) || null;
  return { current, next, pointsToNext: next ? next.points - points : 0 };
}

/** Skill Inheritances available, from the highest checked Inspector Level
 * mission (thresholds in `skillInheritances`), plus the next threshold. */
export function skillInheritances(checked, missionsData) {
  const levels = flattenMissions(missionsData)
    .filter((m) => m.category === "inspector" && checked.has(m.id))
    .map((m) => m.level);
  const highestLevel = levels.length ? Math.max(...levels) : 0;
  const tiers = [...missionsData.skillInheritances].sort((a, b) => a.inspectorLevel - b.inspectorLevel);
  let total = 0;
  for (const t of tiers) if (highestLevel >= t.inspectorLevel) total = t.total;
  const next = tiers.find((t) => t.inspectorLevel > highestLevel) || null;
  return { total, highestLevel, next };
}

/** Moves `delta` Mapae Module Points into (or out of) one module. Clamped to
 * [0, maxLevel], and adding is further capped by the unspent points left
 * (`available` minus everything already allocated). Returns a new object. */
export function allocateModulePoints(alloc, missionsData, key, delta, available) {
  const mod = missionsData.modules.find((m) => m.key === key);
  if (!mod) return alloc;
  const current = alloc[key] || 0;
  const unspent = Math.max(0, available - totalAllocated(alloc));
  const step = delta > 0 ? Math.min(delta, unspent) : delta;
  return { ...alloc, [key]: Math.max(0, Math.min(mod.maxLevel, current + step)) };
}

export function totalAllocated(alloc) {
  return Object.values(alloc).reduce((sum, v) => sum + (v || 0), 0);
}

/** Per-module level, per-level bonus total, and which milestones are unlocked. */
export function modulePerks(alloc, missionsData) {
  return missionsData.modules.map((mod) => {
    const level = alloc[mod.key] || 0;
    return {
      ...mod,
      level,
      perLevelTotal: level * mod.perLevel.pct,
      milestones: mod.milestones.map((ms) => ({ ...ms, unlocked: level >= ms.level })),
    };
  });
}
