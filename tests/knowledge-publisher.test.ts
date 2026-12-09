import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { ensureKnowledgeAccessSchema } from '../src/server/knowledge-access';

test('publisher migration preserves authors and defaults missing authors to application creator', () => {
  const db = new Database(':memory:');
  db.run('CREATE TABLE projects(id INTEGER PRIMARY KEY,owner_user_id INTEGER)');
  db.run('CREATE TABLE nodes(id TEXT PRIMARY KEY,project_id INTEGER,owner_user_id INTEGER)');
  db.run('INSERT INTO projects VALUES(1,10)');
  db.run("INSERT INTO nodes VALUES('legacy',1,NULL),('authored',1,20)");
  ensureKnowledgeAccessSchema(db);
  expect(db.query('SELECT publisher_user_id FROM nodes ORDER BY id').all()).toEqual([{publisher_user_id:20},{publisher_user_id:10}]);
  db.run("INSERT INTO nodes(id,project_id) VALUES('new',1)");
  expect(db.query("SELECT publisher_user_id FROM nodes WHERE id='new'").get()).toEqual({publisher_user_id:10});
  db.run("UPDATE nodes SET publisher_user_id=30 WHERE id='legacy'");
  ensureKnowledgeAccessSchema(db);
  expect(db.query("SELECT publisher_user_id FROM nodes WHERE id='legacy'").get()).toEqual({publisher_user_id:30});
  db.close();
});
