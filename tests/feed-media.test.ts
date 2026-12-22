import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync('public/assets/scripts/application-pages.js', 'utf8');
const candidates = source.slice(source.indexOf('  function imageCandidates('), source.indexOf('  function firstImage('));
const collect = source.slice(source.indexOf('  function feedMediaItems('), source.indexOf('  function feedMediaCard('));
const media = new Function(candidates + collect + ';return feedMediaItems;')();

test('publisher avatar renders emoji, images and safe fallback', () => {
  const helper = source.slice(source.indexOf('  function feedPublisherAvatar('), source.indexOf("  byId('appHomeContent').addEventListener('error'"));
  const escape = (value: string) => value.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const avatar = new Function('escape', candidates + helper + ';return feedPublisherAvatar;')(escape);
  expect(avatar({avatar:'🐱'}, 'Alice')).toBe('🐱');
  expect(avatar({avatar:'/static/uploads/avatar.png'}, 'Alice')).toContain('data-feed-avatar');
  expect(avatar({avatar:''}, 'Alice')).toBe('A');
  expect(avatar({avatar:'<script>'}, 'Alice')).toBe('A');
});

test('initial Feed render and appended results both use rich media cards', () => {
  const render = source.slice(source.indexOf('  function renderHome('), source.indexOf('  function flatten('));
  expect(render).toContain("nodes.map(feedMediaCard).join(");
  expect(render).not.toContain("nodes.map(homeWaterfallCard).join(");
  expect(source).toContain('incoming.map(feedMediaCard)');
  const page = readFileSync('public/index.html', 'utf8');
  expect(page).toMatch(/application-pages\.js\?v=[^"]+/);
});

test('feed accepts mixed JSON media and removes duplicates and unsafe URLs', () => {
  expect(media({ videos: '[{"url":"/video.mp4"}]', images: ['/a.jpg', '/a.jpg', { src: '/b.jpg' }, 'javascript:alert(1)'] }))
    .toEqual([{ kind: 'video', url: '/video.mp4' }, { kind: 'image', url: '/a.jpg' }, { kind: 'image', url: '/b.jpg' }]);
  expect(media({})).toEqual([]);
});

test('carousel wraps in both directions and pauses the departing video', () => {
  const moveSource = source.slice(source.indexOf('  function currentFeedSlide('), source.indexOf("  byId('appHomeContent').addEventListener('scroll'", source.indexOf('  function moveFeedSlide(')));
  const move = new Function(moveSource + ';return moveFeedSlide;')();
  let paused = 0;
  const children = [0, 1, 2].map(i => ({ offsetLeft: 10 + 240 * i, querySelector: () => ({pause: () => paused++}) }));
  const track = {
    firstElementChild: {...children[0], nextElementSibling: children[1]},
    children, childElementCount: children.length, scrollLeft: 0,
    scrollTo({left}: {left: number}) { this.scrollLeft = left; }
  };
  const carousel = { querySelector: () => track };
  move(carousel, -1);
  expect(track.scrollLeft).toBe(480);
  move(carousel, 1);
  expect(track.scrollLeft).toBe(0);
  expect(paused).toBe(2);
});

test('feed renders adjacent previews and only shows controls for multiple items', () => {
  const card = source.slice(source.indexOf('  function feedMediaCard('), source.indexOf('  function feedPublisherAvatar('));
  const render = new Function('feedMediaItems', 'firstCover', 'escape', 'renderFeedKnowledge', card + ';return feedMediaCard;')(
    media, () => '', String, (_: unknown, html: string) => html);
  expect(render({images:['/a.jpg']})).not.toContain('feed-controls');
  const html = render({images:['/a.jpg','/b.jpg']});
  expect(html).toContain('feed-controls');
  expect(html.match(/class="feed-zoom"/g)).toHaveLength(2);
  expect(html).not.toContain(' hidden');
});

test('feed recommends distinct authors and ranks topics by post count', () => {
  const tags = source.slice(source.indexOf('  function knowledgeTags('), source.indexOf('  window.renderKnowledgeTags'));
  const helper = source.slice(source.indexOf('  function feedCommunity('), source.indexOf('  function setupFeedRails('));
  const community = new Function(tags + helper + ';return feedCommunity;')();
  const result = community([
    {publisher:{id:1,username:'self'}, tags:'["A","A","B"]'},
    {publisher:{id:2,username:'known'}, tags:[{name:'B'}]},
    {publisher:{id:3,username:'author'}},
  ], [{id:2,following:true},{id:4,username:'other'}],1);
  expect(result.topics).toEqual(['B','A']);
  expect(result.people.map((u:any)=>u.id)).toEqual([3,4]);
});

test('reading rail skips inaccessible records and preserves history order across projects', () => {
  const block = source.slice(source.indexOf('  function feedReadingList('), source.indexOf('  async function renderFeedReading('));
  const list = new Function(block + ';return feedReadingList;')();
  const rows = Array.from({length:8}, (_, i) => ({id:i+1, project_slug:i%2?'other':'app'}));
  expect(list([{id:null}, ...rows], [])).toEqual({recent:true, items:rows.slice(0,6)});
  const nodes = [{id:'a',viewCount:1},{id:'b',viewCount:12},{id:'c',viewCount:0}];
  expect(list([], nodes)).toEqual({recent:false,items:[nodes[1],nodes[0]]});
  expect(nodes[0].id).toBe('a');
});
