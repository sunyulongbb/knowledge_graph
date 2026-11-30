import { expect, test } from 'bun:test';
import { enterpriseKnowledgePath } from '../src/server/routes/enterprise-knowledge.ts';

test('classification writes are routed to the enterprise store', () => {
  for (const path of ['/api/kb/classes','/api/kb/classes/update','/api/kb/classes/reorder','/api/kb/classes/import','/api/kb/classes/clear']) {
    expect(enterpriseKnowledgePath(path)).toBe(true);
  }
  expect(enterpriseKnowledgePath('/api/kb/classes-other')).toBe(false);
});
