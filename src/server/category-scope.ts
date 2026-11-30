/** Expand a selection within the current application's category definitions. */
export function categoryScope(rows: Array<{ id: string; parent_id?: string | null; parent?: string | null }>, selected: string | null): string[] | null {
  if (!selected) return null;
  if (!rows.some(row => row.id === selected)) return [];
  const ids = new Set([selected]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (ids.has(row.parent_id || row.parent || '') && !ids.has(row.id)) {
        ids.add(row.id); changed = true;
      }
    }
  }
  return [...ids];
}
