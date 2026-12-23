(()=>{
  const host=document.getElementById('applicationHomePanel');
  if(!host)return;
  const page=document.createElement('section');
  page.id='knowledgeTreePage';
  page.innerHTML='<iframe title="知识家族树" loading="eager"></iframe>';
  host.append(page);
  const frame=page.querySelector('iframe');
  window.loadKnowledgeTree=id=>{
    id=String(id||new URLSearchParams(location.hash.slice(1)).get('node')||'').trim();
    if(!id)return;
    const url=new URL('/knowledge-tree.html',location.origin);
    url.searchParams.set('id',id);
    const db=window.getCurrentDbParam?.();
    if(db)url.searchParams.set('db',db);
    if(frame.src!==url.href)frame.src=url.href;
  };
  if(window.kbViewMode==='knowledge_tree')window.loadKnowledgeTree();
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
    if(event.data?.type==='closeKnowledgeTree'){
      const url=window.projectViewUrl?.('knowledge_detail')||new URL('/',location.origin);
      url.hash=new URLSearchParams({node:event.data.id||''}).toString();
      location.assign(url.href);
    }
  });
})();
