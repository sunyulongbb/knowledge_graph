/** Keep legacy single-body knowledge as Chinese and preserve explicit empty values. */
export function knowledgeTexts(node: Record<string, any>): Record<string, string> {
  let data = node.data;
  try { if (typeof data === 'string') data = JSON.parse(data); } catch { data = {}; }
  let raw = node.wiki_md_by_language ?? data?.wiki_md_by_language;
  try { if (typeof raw === 'string') raw = JSON.parse(raw); } catch { raw = {}; }
  const texts: Record<string, string> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const [lang, value] of Object.entries(raw)) if (typeof value === 'string') texts[lang] = value;
  // Once localized text exists it is authoritative. The old scalar is only
  // a fallback for knowledge that has never stored a Chinese language entry.
  if (!Object.hasOwn(texts, 'zh') && typeof node.wiki_md === 'string') texts.zh = node.wiki_md;
  return texts;
}
export function knowledgeText(node: Record<string, any>, language = 'zh'): string { return knowledgeTexts(node)[language] || ''; }
export function knowledgeTextLanguage(value: unknown): 'zh' | 'en' {
  if (value == null || value === 'zh') return 'zh';
  if (value === 'en') return 'en';
  throw new TypeError('正文语言仅支持中文或英文');
}
