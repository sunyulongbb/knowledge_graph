import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync('public/assets/scripts/application-pages.js', 'utf8');
function setup(feed: string, query: string, api: any) {
  const helpers = source.slice(source.indexOf('  function homeFeedOrder()'), source.indexOf('  function syncHomeAuthActions()'));
  const loader = source.slice(source.indexOf('  async function loadHomePage('), source.indexOf('  function renderHome('));
  return new Function('homeFeed', 'homeQuery', 'api', 'window', `
    let homeVersion=0,homePage=1,homeTotal=0,homeBusy=false,homeError='',homeRetry={},homeSelectedCategory='science',homeNodes=[],homeVisibleNodes=[],homeFeedExhausted=false,homeRecommendationSeed='seed';
    const homePageSize=24; function renderHome(){} function updateHomeInfiniteStatus(){} function homeWaterfallCard(node){return node.id;}
    ${helpers}
    ${loader}
    return {load:loadHomePage,month:loadNewsMonth,months:loadRemainingNews,state:()=>({homeFeed,homeQuery,homeSelectedCategory,homeNodes})};
  `)(feed, query, api, {});
}
test('search and category combine in place while retaining each feed sorting', async () => {
  for (const [feed, order] of [['for-you', 'richness'], ['news', 'modified_desc'], ['popular', 'popular']]) {
    const calls: any[] = [];
    const h = setup(feed!, '地球', async (path: string, params: any) => { calls.push([path, params]); return { total: 1, nodes: [{ id: 'Q1' }], months: [] }; });
    await h.load(1, 'science');
    expect(calls[0]).toEqual(['/api/kb/discover/search', expect.objectContaining({ q: '地球', class_id: 'science', order })]);
    expect(h.state()).toMatchObject({ homeFeed: feed, homeQuery: '地球', homeSelectedCategory: 'science' });
  }
});
test('For You uses recommendations when no search keyword is present', async () => {
  let path: string | undefined;
  const h = setup('for-you', '', async (url: string) => { path = url; return { total: 0, nodes: [] }; });
  await h.load(1);
  expect(path).toBe('/api/kb/recommendations');
});
test('latest month counts and month contents use the current search and category', async () => {
  const calls: any[] = [];
  const h = setup('news', 'Earth', async (path: string, params: any) => { calls.push([path, params]); return params.publication_months ? { months: [{ month: '2026-11' }] } : { total: 1, nodes: [{ id: 'Q1' }] }; });
  await h.months(0);
  expect(calls).toHaveLength(2);
  for (const [, params] of calls) expect(params).toMatchObject({ q: 'Earth', class_id: 'science', date_field: 'updated' });
  expect(calls[1][1].publication_month).toBe('2026-11');
  expect(h.state().homeNodes[0].id).toBe('Q1');
});
test('submitting or clearing the search updates current results without a route change', () => {
  const handlers: any = {}; const input: any = { value: '  Earth  ', addEventListener(type: string, fn: any) { handlers[type] = fn; } };
  const form = { addEventListener(type: string, fn: any) { handlers[`form:${type}`] = fn; } };
  const block = source.slice(source.indexOf('  byId("appHomeSearchForm")?.addEventListener("submit"'), source.indexOf('  byId("appHomeBrowse")'));
  const calls: any[] = [];
  const state = new Function('byId', 'loadHomePage', `let homeQuery='',homeSelectedCategory='science',homeNodes=[1],homeVisibleNodes=[1],homePage=5,homeTotal=100,homeFeedExhausted=true;${block};return ()=>({homeQuery,homePage});`)(
    (id: string) => id === 'appHomeSearchForm' ? form : input, (...args: any[]) => calls.push(args));
  handlers['form:submit']({ preventDefault() {} });
  expect(state()).toEqual({ homeQuery: 'Earth', homePage: 1 });
  expect(calls).toEqual([[1, 'science']]);
  input.value = ''; handlers.input({ target: input });
  expect(state().homeQuery).toBe('');
  expect(calls).toHaveLength(2);
});
