import type { Database } from 'bun:sqlite';

export function createSocialHandler(db: Database, getUser: (req: Request) => any,
  readNode: (req: Request, project: any, id: string) => Promise<any>) {
  db.run(`CREATE TABLE IF NOT EXISTS user_follows(follower_id INTEGER NOT NULL,following_id INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(follower_id,following_id),CHECK(follower_id<>following_id))`);
  db.run('CREATE INDEX IF NOT EXISTS user_follows_target ON user_follows(following_id,follower_id)');
  db.run(`CREATE TABLE IF NOT EXISTS friend_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,sender_id INTEGER NOT NULL,
    recipient_id INTEGER NOT NULL,project_id INTEGER NOT NULL,node_id TEXT NOT NULL,title TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,read_at TEXT)`);
  db.run('CREATE INDEX IF NOT EXISTS friend_messages_recipient ON friend_messages(recipient_id,id)');
  const mutual = (a: number,b: number) => !!db.query(`SELECT 1 FROM user_follows a JOIN user_follows b
    ON a.follower_id=b.following_id AND a.following_id=b.follower_id WHERE a.follower_id=? AND a.following_id=?`).get(a,b);
  return async (req: Request,url: URL) => {
    if (!url.pathname.startsWith('/api/social/')) return null;
    const user = getUser(req);
    const publicProfile=url.pathname.match(/^\/api\/social\/profile\/(\d+)$/);
    if(publicProfile && req.method==='GET') {
      const id=Number(publicProfile[1]);
      const profile=db.query("SELECT id,username,display_name AS displayName,avatar,created_at AS createdAt FROM users WHERE id=? AND COALESCE(status,'active')<>'disabled'").get(id) as any;
      if(!profile)return Response.json({error:'用户不存在'},{status:404});
      const count=(sql:string)=>(db.query(sql).get(id) as any).n;
      return Response.json({user:profile,isSelf:user?.id===id,
        following:!!db.query('SELECT 1 FROM user_follows WHERE follower_id=? AND following_id=?').get(user?.id||-1,id),
        mutual:user?mutual(user.id,id):false,
        counts:{following:count('SELECT COUNT(*) AS n FROM user_follows WHERE follower_id=?'),followers:count('SELECT COUNT(*) AS n FROM user_follows WHERE following_id=?'),friends:count('SELECT COUNT(*) AS n FROM user_follows a JOIN user_follows b ON a.follower_id=b.following_id AND a.following_id=b.follower_id WHERE a.follower_id=?')}});
    }
    if (!user) return Response.json({error:'请先登录'},{status:401});
    try {
      const path=url.pathname, method=req.method;
      if(path==='/api/social/stats' && method==='GET') {
        const count=(sql:string)=>(db.query(sql).get(user.id) as any).n;
        return Response.json({following:count('SELECT COUNT(*) AS n FROM user_follows WHERE follower_id=?'),
          followers:count('SELECT COUNT(*) AS n FROM user_follows WHERE following_id=?'),
          friends:count('SELECT COUNT(*) AS n FROM user_follows a JOIN user_follows b ON a.follower_id=b.following_id AND a.following_id=b.follower_id WHERE a.follower_id=?'),
          unread:count('SELECT COUNT(*) AS n FROM friend_messages WHERE recipient_id=? AND read_at IS NULL')});
      }
      if (['/api/social/users','/api/social/following','/api/social/followers'].includes(path) && method==='GET') {
        const q='%'+(url.searchParams.get('q')||'').slice(0,80)+'%';
        const users=db.query(`SELECT u.id,u.username,u.display_name AS displayName,u.avatar,
          EXISTS(SELECT 1 FROM user_follows WHERE follower_id=? AND following_id=u.id) AS following,
          EXISTS(SELECT 1 FROM user_follows WHERE follower_id=u.id AND following_id=?) AS followsYou
          FROM users u WHERE u.id<>? AND COALESCE(u.status,'active')<>'disabled'
          ${path.endsWith('/following') ? 'AND EXISTS(SELECT 1 FROM user_follows WHERE follower_id=? AND following_id=u.id)' : path.endsWith('/followers') ? 'AND EXISTS(SELECT 1 FROM user_follows WHERE following_id=? AND follower_id=u.id)' : ''}
          AND (u.username LIKE ? OR u.display_name LIKE ?) ORDER BY u.id LIMIT 100`).all(user.id,user.id,user.id,...(path.endsWith('/following')||path.endsWith('/followers')?[user.id]:[]),q,q) as any[];
        return Response.json({items:users.map(u=>({...u,mutual:!!u.following&&!!u.followsYou}))});
      }
      const follow=path.match(/^\/api\/social\/follow\/(\d+)$/);
      if(follow && ['POST','DELETE'].includes(method)) {
        const target=Number(follow[1]);
        if(target===user.id || !db.query("SELECT id FROM users WHERE id=? AND COALESCE(status,'active')<>'disabled'").get(target)) return Response.json({error:'无效用户'},{status:400});
        if(method==='POST') db.run('INSERT OR IGNORE INTO user_follows(follower_id,following_id) VALUES(?,?)',[user.id,target]);
        else db.run('DELETE FROM user_follows WHERE follower_id=? AND following_id=?',[user.id,target]);
        return Response.json({following:method==='POST',mutual:mutual(user.id,target)});
      }
      if(path==='/api/social/friends' && method==='GET') return Response.json({items:db.query(`SELECT u.id,u.username,u.display_name AS displayName,u.avatar FROM users u
        JOIN user_follows a ON a.following_id=u.id AND a.follower_id=? JOIN user_follows b ON b.follower_id=u.id AND b.following_id=?
        WHERE COALESCE(u.status,'active')<>'disabled' ORDER BY u.id`).all(user.id,user.id)});
      if(path==='/api/social/messages' && method==='POST') {
        const body=await req.json() as any;
        const target=Number(body.recipientId), id=String(body.nodeId||'').slice(0,512);
        if(!mutual(user.id,target) || !db.query("SELECT id FROM users WHERE id=? AND COALESCE(status,'active')<>'disabled'").get(target)) return Response.json({error:'只能分享给互相关注的好友'},{status:403});
        const project=db.query('SELECT * FROM projects WHERE name=? OR CAST(id AS TEXT)=?').get(String(body.db||'default'),String(body.db||'default')) as any;
        if(!project || !id) return Response.json({error:'知识不存在'},{status:404});
        const node=await readNode(req,project,id);
        if(!node) return Response.json({error:'无权分享此知识'},{status:403});
        if(node.visibility==='private' && Number(node.owner_user_id)!==target && Number(project.owner_user_id)!==target) return Response.json({error:'好友没有此私密知识的访问权限'},{status:403});
        const title=String(typeof node.name==='string' ? node.name : node.labels?.zh?.value || node.labels?.en?.value || node.label || id).slice(0,500);
        db.transaction(()=>{
          if(!mutual(user.id,target)) throw Error('好友关系已变更');
          db.run('INSERT INTO friend_messages(sender_id,recipient_id,project_id,node_id,title) VALUES(?,?,?,?,?)',[user.id,target,project.id,id,title]);
          db.run('INSERT INTO user_notifications(user_id,project_id,message) VALUES(?,?,?)',[target,project.id,`${user.displayName||user.username} 分享了知识：${title}，请在好友消息中查看`]);
        })();
        return Response.json({ok:true},{status:201});
      }
      if(path==='/api/social/messages' && method==='GET') return Response.json({items:db.query(`SELECT m.*,u.username,u.display_name AS displayName,u.avatar,p.name AS project_slug
        FROM friend_messages m JOIN users u ON u.id=m.sender_id JOIN projects p ON p.id=m.project_id
        WHERE m.recipient_id=? ORDER BY m.id DESC LIMIT 100`).all(user.id),unread:(db.query('SELECT COUNT(*) AS n FROM friend_messages WHERE recipient_id=? AND read_at IS NULL').get(user.id) as any).n});
      if(path==='/api/social/messages/read' && method==='POST') {
        const body=await req.json() as any;
        db.run('UPDATE friend_messages SET read_at=CURRENT_TIMESTAMP WHERE id=? AND recipient_id=?',[Number(body.id),user.id]);
        return Response.json({ok:true});
      }
      return Response.json({error:'不支持的操作'},{status:405});
    } catch { return Response.json({error:'操作失败，请重试'},{status:400}); }
  };
}
