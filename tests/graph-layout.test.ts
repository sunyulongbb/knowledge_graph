import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const load = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const graph = new Function('window', load('../public/assets/scripts/graph-layout.js') +
  '\nreturn window.kbGraphLayout;')({});
const cytoscape = new Function('module', 'exports', load('../public/js/cytoscape.min.js') +
  '\nreturn module.exports;')({ exports: {} }, {});

type Point = { x: number, y: number };
type Pair = [string, string];
function arrange(ids: string[], edges: Pair[], owner = '', size = [960, 600]) {
  const elements = [
    ...ids.map(id => ({ data: { id, type: id.split('-')[0] } })),
    ...edges.map(([source, target], i) => ({ data: { id: 'edge-' + i, source, target } })),
  ];
  // Verify the initial layout runs without depending on a global cy instance.
  const cy = cytoscape({ headless: true, elements, layout: graph.options({}, owner) });
  try {
    if (size[0] !== 960 || size[1] !== 600) {
      cy.width = () => size[0];
      cy.height = () => size[1];
      cy.layout(graph.options({ fit: false }, owner)).run();
    }
    return new Map<string, Point>(ids.map(id => [id, { ...cy.getElementById(id).position() }]));
  } finally {
    cy.destroy();
  }
}

test('centres the requested owner with either id format, including the single-node case', () => {
  expect(arrange([], []).size).toBe(0);
  expect(arrange(['a'], [], 'entity/a').get('a')).toEqual({ x: 480, y: 300 });
  expect(arrange(['entity/a', 'b'], [['entity/a', 'b']], 'a').get('entity/a')).toEqual({ x: 480, y: 300 });
  expect(graph.options({ fit: false, animate: true, randomize: true }, 'a'))
    .toMatchObject({ name: 'preset', padding: 70, fit: false, animate: true });
});

test('uses unique neighbours as fallback degree and handles cycles and disconnected nodes', () => {
  const edges: Pair[] = [['a','b'], ['b','a'], ['a','b'], ['a','a'], ['b','c'], ['d','b'], ['c','d']];
  const ids = ['e', 'd', 'c', 'b', 'a'];
  const positions = arrange(ids, edges, 'missing');
  expect(positions.get('b')).toEqual({ x: 480, y: 300 });
  expect(arrange(ids.reverse(), edges.reverse())).toEqual(positions);
  expect(new Set([...positions.values()].map(p => p.x + ',' + p.y)).size).toBe(5);
});

test('keeps ontology sectors together and reserves the vertical ray below the centre', () => {
  const ids = ['a-4', 'b-1', 'c-3', 'b-4', 'a-3', 'c-1', 'b-2', 'a-2', 'c-2'];
  const edges = ids.map((id, i): Pair => i % 2 ? [id, 'root'] : ['root', id]);
  const pos = arrange(['root', ...ids], edges, 'root', [1280, 720]);
  const around = ids.map(id => {
    const { x, y } = pos.get(id)!;
    expect(y < 360 || Math.abs(x - 640) > 55).toBe(true);
    return { type: id[0], angle: Math.atan2(y - 360, x - 640) };
  }).sort((a, b) => a.angle - b.angle);
  expect(around.filter((item, i) => item.type !== around[(i + 1) % ids.length]!.type)).toHaveLength(3);
  const xs = [...pos.values()].map(p => p.x);
  const ys = [...pos.values()].map(p => p.y);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1.5 * (Math.max(...ys) - Math.min(...ys)));
});

test('a newly expanded family stays on the same side as its parent', () => {
  const p = arrange(['root','first','second','left','right'], [
    ['root','first'], ['second','root'], ['left','first'], ['first','right'],
  ], 'root');
  expect(p.get('first')!.x).toBeLessThan(480);
  for (const child of ['left','right']) {
    expect(p.get(child)!.x).toBeLessThan(p.get('first')!.x);
  }
});

test('a filtered layout excludes hidden nodes and leaves their positions in place', () => {
  const cy = cytoscape({ headless: true, styleEnabled: true, layout: { name: 'preset' },
    elements: [
      { data: { id: 'hidden' }, position: { x: 12, y: 24 } },
      { data: { id: 'a' } }, { data: { id: 'b' } },
      { data: { source: 'a', target: 'b' } }, { data: { source: 'hidden', target: 'b' } },
    ],
  });
  try {
    cy.getElementById('hidden').hide();
    cy.layout(graph.options({ fit: false }, 'hidden')).run();
    expect(cy.getElementById('hidden').position()).toEqual({ x: 12, y: 24 });
    expect(cy.getElementById('a').position()).toEqual({ x: 480, y: 300 });
  } finally {
    cy.destroy();
  }
});

test('dense layers preserve avatar and label space on narrow and wide canvases', () => {
  const ids = Array.from({ length: 230 }, (_, i) => String(i));
  const edges: Pair[] = ids.slice(1).map((id, i) => [i < 50 ? '0' : String((i % 50) + 1), id]);
  for (const size of [[370, 650], [1260, 670]]) {
    const points = [...arrange(ids, edges, '0', size).values()];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      for (const b of points.slice(i + 1)) {
        if (!(Math.abs(a.x - b.x) >= 112 || Math.abs(a.y - b.y) >= 80)) {
          throw new Error('Node or label overlap at ' + JSON.stringify([a, b]));
        }
      }
    }
  }
});
