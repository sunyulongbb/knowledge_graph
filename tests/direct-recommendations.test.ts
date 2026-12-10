import { expect, test } from 'bun:test';
import { buildRelationInsights } from '../src/server/relation-insights.ts';
test('recommendations include only unique direct neighbors in both directions', () => {
  const node = (id: string) => ({id, _id: `entity/${id}`, name:id});
  const center=node('center'), a=node('a'), b=node('b'), c=node('c');
  const edge=(id: string, from: any, to: any) => ({_key:id, _from:from._id, _to:to._id, property_id:id});
  const one=edge('one',center,a), two=edge('two',b,center);
  const result=buildRelationInsights(center,[
    {vertices:[center,a],edges:[one]}, {vertices:[center,a],edges:[one]},
    {vertices:[center,b],edges:[two]},
    {vertices:[center,a,c],edges:[one,edge('three',a,c)]},
  ], value=>value).relationInsights;
  expect(result.recommendations.map(item=>item.node.id).sort()).toEqual(['a','b']);
  expect(result.recommendations.every(item=>item.paths.every((path: any)=>path.steps.length===1))).toBe(true);
  expect(result.indirect).toEqual([]);
  expect(result.maxDepth).toBe(1);
});
