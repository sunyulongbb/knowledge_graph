import {Database} from 'bun:sqlite';
import {expect,test} from 'bun:test';
import {attachKnowledgePublishers} from '../src/server/knowledge-card-publishers';
test('recommendation cards use authoritative knowledge publisher rather than stale search data',()=>{
  const db=new Database(':memory:');
  db.run('CREATE TABLE users(id INTEGER,username TEXT,display_name TEXT,avatar TEXT)');
  db.run("INSERT INTO users VALUES(1,'owner','Creator','🐱'),(2,'publisher','Publisher','/avatar.png')");
  const result=attachKnowledgePublishers(db,[{id:'a',publisher_user_id:1},{id:'b'}],
    [{id:'a',publisher_user_id:2,engagement:{likes:8}},{id:'b',publisher_user_id:null}],1);
  expect(result[0].publisher).toEqual({id:2,username:'publisher',displayName:'Publisher',avatar:'/avatar.png'});
  expect(result[0].engagement.likes).toBe(8);
  expect(result[1].publisher.id).toBe(1);
  db.close();
});
