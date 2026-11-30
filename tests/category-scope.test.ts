import {expect,test} from 'bun:test';
import {categoryScope} from '../src/server/category-scope.ts';

const rows = [{id:'parent'},{id:'child',parent_id:'parent'},{id:'grandchild',parent:'child'},{id:'other'}];
test('parent recommendation filter includes every descendant and excludes other branches', () => {
  expect(categoryScope(rows,'parent')).toEqual(['parent','child','grandchild']);
  expect(categoryScope(rows,'child')).toEqual(['child','grandchild']);
  expect(categoryScope(rows,'other')).toEqual(['other']);
});
test('cleared filter is unrestricted and unknown categories do not broaden access', () => {
  expect(categoryScope(rows,null)).toBeNull();
  expect(categoryScope(rows,'missing')).toEqual([]);
});
test('cycles terminate without duplicating categories', () => {
  expect(categoryScope([{id:'a',parent:'b'},{id:'b',parent:'a'}],'a')).toEqual(['a','b']);
});
