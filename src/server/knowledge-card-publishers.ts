import type { Database } from 'bun:sqlite';
type Row=Record<string,any>;

export function attachKnowledgePublishers(db: Database, nodes: Row[], records: Row[], fallbackUserId?: number) {
  const byId=new Map(records.map(row=>[String(row.id),row]));
  const users=new Map<number,any>();
  return nodes.map(node=>{
    const id=String(node.sqlite_id||node.id||node._id||'').replace(/^entity\//,'');
    const record=byId.get(id);
    const publisherId=Number(record?.publisher_user_id||record?.owner_user_id||fallbackUserId||node.publisher_user_id||node.owner_user_id);
    if(!users.has(publisherId))users.set(publisherId,db.query('SELECT id,username,display_name,avatar FROM users WHERE id=?').get(publisherId||-1));
    const publisher=users.get(publisherId);
    return {...node,...record,publisher_user_id:publisherId||null,publisher:publisher?{
      id:publisher.id,username:publisher.username,displayName:publisher.display_name||publisher.username,avatar:publisher.avatar||'',
    }:null};
  });
}
