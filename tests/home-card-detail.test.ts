import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync('public/assets/scripts/application-pages.js', 'utf8');
test('home card media and title clicks both open the knowledge detail page', () => {
  const start = source.indexOf('    const homeNodeButton = event.target.closest("[data-home-node-id]");');
  const end = source.indexOf('    if (event.target.closest("[data-home-inspiration-open]"))', start);
  const helper = source.slice(source.indexOf('  function openHomeNodeDetail('), source.indexOf('  function homeNewsTimeline('));
  const views: any[] = [];
  const click = new Function('window', 'homeNodes', 'homeVisibleNodes', `${helper};return function(event){${source.slice(start, end)}};`)(
    { setViewMode: (...args: any[]) => views.push(args) }, [{ id: 'Q1' }], []);
  for (const homeOpen of ['shorts', undefined]) click({ target: { closest: () => ({ dataset: { homeNodeId: 'Q1', homeOpen } }) } });
  expect(views).toEqual([['knowledge_detail', { targetNodeId: 'Q1' }], ['knowledge_detail', { targetNodeId: 'Q1' }]]);
});
