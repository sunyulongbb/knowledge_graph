import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/assets/scripts/detail-language.js', import.meta.url), 'utf8');
function setup(saved = '') {
  class Element {
    children: any[] = []; textContent = ''; className = ''; lang = ''; style: any = {}; dataset: any = {}; attributes: any = {};
    classList = { toggle: (_name: string, _on: boolean) => {} };
    replaceChildren() { this.children = []; }
    appendChild(child: any) { this.children.push(child); }
    setAttribute(key: string, value: string) { this.attributes[key] = value; }
  }
  const hosts = Object.fromEntries(['wikiTopTitle', 'wikiTopDesc', 'wikiAliases', 'detailLanguageNote'].map(id => [id, new Element()]));
  const buttons = ['zh', 'en', 'bilingual'].map(mode => { const el = new Element(); el.dataset.detailLanguage = mode; return el; });
  let click: any;
  const document = { getElementById: (id: string) => hosts[id], createElement: () => new Element(), querySelectorAll: () => buttons, addEventListener: (_: string, fn: any) => { click = fn; } };
  const storage: any = { value: saved, getItem() { return this.value; }, setItem(_key: string, value: string) { this.value = value; } };
  const window: any = {};
  new Function('window', 'document', 'localStorage', source)(window, document, storage);
  const select = (mode: string) => click({ target: { closest: () => buttons.find(button => button.dataset.detailLanguage === mode) } });
  return { api: window.kbDetailLanguage, hosts, buttons, select, storage };
}
const entity = { labels: { zh: { value: '地球' }, en: { value: 'Earth' } }, descriptions: { zh: '行星', en: 'Planet' }, aliases_by_language: { zh: ['蓝星'], en: [{ value: 'Terra' }] } };
test('detail language switches existing content without changing the entity and remembers preference', () => {
  const { api, hosts, buttons, select, storage } = setup();
  api.show(entity);
  expect(hosts.wikiTopTitle.children[0].children[0].textContent).toBe('地球');
  select('en');
  expect(hosts.wikiTopTitle.children[0].children[0].textContent).toBe('Earth');
  expect(hosts.wikiAliases.children[0].children[0].textContent).toBe('Terra');
  expect(buttons[1].attributes['aria-pressed']).toBe('true');
  expect(storage.value).toBe('en');
  select('bilingual');
  expect(hosts.wikiTopDesc.children.map((column: any) => [column.lang, column.children[1].textContent])).toEqual([['zh', '行星'], ['en', 'Planet']]);
  expect(entity.labels.en.value).toBe('Earth');
});
test('missing translations are explicit and flattened fallback is never mislabeled as Chinese', () => {
  const { api, hosts } = setup('bilingual');
  api.show({ labels: { en: { value: '<script>Earth</script>' } }, name: 'Earth', label_zh: 'Earth' });
  expect(hosts.wikiTopTitle.children[0].children[1].textContent).toBe('暂无中文名称');
  expect(hosts.wikiTopTitle.children[1].children[1].textContent).toBe('<script>Earth</script>');
  expect(api.localized({ name: '旧实体' }, 'labels', 'zh')).toBe('旧实体');
  expect(api.localized({ labels: { 'zh-hans': '简体', zh: '中文' } }, 'labels', 'zh')).toBe('中文');
});
