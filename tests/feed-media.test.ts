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
  expect(page).toContain('application-pages.js?v=20261209-recommendation-refine');
});

test('feed accepts mixed JSON media and removes duplicates and unsafe URLs', () => {
  expect(media({ videos: '[{"url":"/video.mp4"}]', images: ['/a.jpg', '/a.jpg', { src: '/b.jpg' }, 'javascript:alert(1)'] }))
    .toEqual([{ kind: 'video', url: '/video.mp4' }, { kind: 'image', url: '/a.jpg' }, { kind: 'image', url: '/b.jpg' }]);
  expect(media({})).toEqual([]);
});

test('carousel wraps in both directions and pauses the departing video', () => {
  const moveSource = source.slice(source.indexOf('  function moveFeedSlide('), source.indexOf("  byId('appHomeContent').addEventListener('click', event => {", source.indexOf('  function moveFeedSlide(')));
  const move = new Function(moveSource + ';return moveFeedSlide;')();
  let paused = 0;
  const slides = [false, true, true].map(hidden => ({ hidden, querySelectorAll: () => [{ pause: () => paused++ }] }));
  const count = { textContent: '' };
  const carousel = { querySelectorAll: () => slides, querySelector: () => count };
  move(carousel, -1);
  expect(slides.map(slide => slide.hidden)).toEqual([true, true, false]);
  expect(count.textContent).toBe('3 / 3');
  move(carousel, 1);
  expect(slides.map(slide => slide.hidden)).toEqual([false, true, true]);
  expect(paused).toBe(2);
});
