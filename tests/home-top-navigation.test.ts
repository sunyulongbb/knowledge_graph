import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync('public/assets/scripts/home-top-navigation.js', 'utf8');
const pages = readFileSync('public/assets/scripts/application-pages.js', 'utf8');
function setup() {
  class Element {
    tag: string; children: Element[] = []; dataset: any = {}; attributes: any = {}; textContent = ''; className = ''; open = false; hidden = false; listeners: any = {};
    constructor(tag = 'div') { this.tag = tag; }
    classList = { toggle: (_name: string, _value: boolean) => {} };
    append(...items: Element[]) { this.children.push(...items); }
    appendChild(item: Element) { this.children.push(item); }
    replaceChildren() { this.children = []; }
    addEventListener(type: string, fn: any) { this.listeners[type] = fn; }
    setAttribute(key: string, value: string) { this.attributes[key] = value; }
    removeAttribute(key: string) { delete this.attributes[key]; }
    querySelectorAll(selector: string): Element[] {
      const descendants = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]);
      if (selector === '*') return descendants;
      return descendants.filter(child => selector === '[data-top-category]' ? 'topCategory' in child.dataset : child.tag === 'details' && (!selector.includes('.home-top-category-root') || child.className === 'home-top-category-root') && (!selector.includes('[open]') || child.open));
    }
    querySelector(selector: string) { return this.querySelectorAll(selector)[0]; }
  }
  const nodes: any = Object.fromEntries(['homeTopCategories', 'homeTopHeader', 'homeTopBrand', 'homeTopAccountLabel'].map(id => [id, new Element()]));
  const window: any = {};
  new Function('window', 'document', source)(window, { getElementById: (id: string) => nodes[id], createElement: (tag: string) => new Element(tag), addEventListener() {} });
  return { api: window.homeTopNavigation, nodes };
}
test('navigation builds ordered roots from flat or nested categories without losing orphan categories', () => {
  const { api } = setup();
  const result = api.categoryTree([{ id: 'child', name: '子分类', parent_id: 'root' }, { id: 'root', name: '主分类', sort_order: 2 }, { id: 'first', sort_order: 1, children: [{ id: 'nested' }] }, { id: 'orphan', parent_id: 'missing', sort_order: 3 }]);
  expect(result.roots.map((node: any) => node.id)).toEqual(['first', 'root', 'orphan']);
  expect(result.records.get('root').children[0].id).toBe('child');
  expect(result.records.get('first').children[0].id).toBe('nested');
});
test('invalid cyclic relationships cannot recurse forever and duplicate categories appear once', () => {
  const { api } = setup();
  const result = api.categoryTree([{ id: 'a', parent_id: 'b' }, { id: 'b', parent_id: 'a' }, { id: 'self', parent_id: 'self' }, { id: 'a' }]);
  expect(result.records.size).toBe(3);
  expect(result.roots).toHaveLength(3);
});
test('category selection delegates to the current application filter and renders names as text', () => {
  const { api, nodes } = setup(); const selections: string[] = [];
  api.render([{ id: 'root', name: '<script>Category</script>', children: [{ id: 'child', name: '子分类' }] }], (id: string) => selections.push(id));
  expect(nodes.homeTopCategories.children[1].children[0].textContent).toBe('<script>Category</script>');
  const child = nodes.homeTopCategories.querySelectorAll('[data-top-category]').find((element: any) => element.dataset.topCategory === 'child');
  nodes.homeTopCategories.listeners.click({ target: { closest: () => child } });
  expect(selections).toEqual(['child']);
  expect(child.attributes['aria-current']).toBe('true');
  api.sync({ title: '我的应用', visible: false, signedIn: true });
  expect(nodes.homeTopHeader.hidden).toBe(true);
  expect(nodes.homeTopCategories.hidden).toBe(true);
  api.sync({ visible: true });
  expect(nodes.homeTopCategories.hidden).toBe(false);
});
test('dropdown shows category groups and every descendant without nested accordion menus', () => {
  const { api, nodes } = setup();
  api.render([{ id: 'fitness', name: '健身', children: [{ id: 'training', name: '训练计划', children: [{ id: 'strength', name: '力量训练', children: [{ id: 'arms', name: '手臂' }] }] }] }], () => {});
  const root = nodes.homeTopCategories.children[1];
  const panel = root.children[1];
  expect(panel.children[0].className).toBe('home-top-category-columns');
  expect(panel.children[0].children[0].children[0].children[0].textContent).toBe('训练计划');
  expect(root.querySelectorAll('details')).toHaveLength(0);
  expect(root.querySelectorAll('[data-top-category]').map((element: any) => element.dataset.topCategory)).toEqual(['training', 'strength', 'arms', 'fitness']);
  expect(panel.children[1].className).toBe('home-top-category-footer');
});
test('top navigation filters the current feed without changing pages', () => {
  const start = pages.indexOf('    window.homeTopNavigation?.render(homeCategories, category => {');
  const end = pages.indexOf('    const currentSlug =', start);
  const snippet = pages.slice(start, end);
  const calls: any[] = []; let select: any;
  const inspect = new Function('window', 'loadHomePage', `let homeCategories=[],results=[{}, {status:'fulfilled'}],homeFeed='news',homeSelectedCategory='',homeNodes=[1],homeVisibleNodes=[1],homePage=3,homeTotal=20,homeFeedExhausted=true;function writeHomeFeedRoute(){} function syncHomeNavigation(){} ${snippet};return ()=>({homeFeed,homeSelectedCategory,homePage});`)(
    { homeTopNavigation: { render: (_rows: any, callback: any) => { select = callback; }, setSelected() {} } }, (...args: any[]) => calls.push(args));
  select('child');
  expect(calls).toEqual([[1, 'child']]);
  expect(inspect()).toEqual({ homeFeed: 'news', homeSelectedCategory: 'child', homePage: 1 });
});
