/** Read one shared body. Legacy language maps are read-only compatibility data. */
export function knowledgeText(node: Record<string, any>): string {
  if (typeof node.wiki_md === 'string') return node.wiki_md;
  let data = node.data;
  try { if (typeof data === 'string') data = JSON.parse(data); } catch { data = {}; }
  let raw = node.wiki_md_by_language ?? data?.wiki_md_by_language;
  try { if (typeof raw === 'string') raw = JSON.parse(raw); } catch { raw = {}; }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (typeof raw.zh === 'string') return raw.zh;
    return Object.values(raw).find((value): value is string => typeof value === 'string' && Boolean(value.trim())) || '';
  }
  return '';
}
