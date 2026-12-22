import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';

const install = new Function('window', 'navigator', readFileSync('public/assets/scripts/browser-compat.js','utf8'));

test('LAN HTTP provides UUIDs before application scripts start', () => {
  const html = readFileSync('public/index.html','utf8');
  const start = html.indexOf('/assets/scripts/browser-compat.js');
  expect(start).toBeGreaterThan(0);
  expect(start).toBeLessThan(html.indexOf('/assets/scripts/application-scope.js'));
  const browser: any = {crypto:{getRandomValues:crypto.getRandomValues.bind(crypto)}};
  install(browser, {});
  const id = browser.crypto.randomUUID();
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(browser.crypto.randomUUID()).not.toBe(id);
});

test('native UUID remains unchanged and manual copy is offered only when needed', async () => {
  const prompts:string[] = [];
  const native = ()=>'native';
  const browser:any = {crypto:{randomUUID:native}, prompt:(_:string,url:string)=>prompts.push(url)};
  const nav:any = {};
  install(browser,nav);
  expect(browser.crypto.randomUUID).toBe(native);
  expect(await browser.copyKnowledgeLink('one')).toBe(false);
  nav.clipboard = {writeText:async()=>{throw Error('denied')}};
  expect(await browser.copyKnowledgeLink('two')).toBe(false);
  nav.clipboard.writeText = async()=>{};
  expect(await browser.copyKnowledgeLink('three')).toBe(true);
  expect(prompts).toEqual(['one','two']);
});
