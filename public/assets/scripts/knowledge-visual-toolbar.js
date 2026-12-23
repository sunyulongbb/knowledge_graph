(()=>{
  const nodeId=()=>new URLSearchParams(location.hash.slice(1)).get('node')||window.kbActiveDetailRouteId||window.kbActiveDetailNodeId||'';
  function add(panel,view){
    if(!panel||panel.querySelector('.knowledge-visual-toolbar'))return;
    const bar=document.createElement('div');
    bar.className='detail-navigation knowledge-visual-toolbar';
    bar.innerHTML='<div class="detail-navigation-leading"><button class="detail-back-btn" type="button" data-view="knowledge_detail"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span>返回详情</span></button><nav class="detail-breadcrumbs" aria-label="当前位置"><span data-crumb>知识详情</span><span aria-hidden="true"> / </span><strong data-title></strong></nav></div><div class="detail-entity-navigation" role="group" aria-label="切换视图"><button type="button" class="btn detail-open-graph" data-view="knowledge_graph"><i class="fa-solid fa-diagram-project" aria-hidden="true"></i><span>关系图</span></button><button type="button" class="btn detail-open-graph" data-view="knowledge_tree"><i class="fa-solid fa-sitemap" aria-hidden="true"></i><span>树图</span></button></div>';
    bar.querySelector('[data-title]').textContent=view==='knowledge_graph'?'关系图':'树图';
    bar.querySelector(`[data-view="${view}"]`)?.classList.add('active');
    bar.addEventListener('click',event=>{
      const target=event.target.closest('[data-view]');
      if(!target)return;
      const next=target.dataset.view,id=nodeId();
      if(next===view)return;
      window.setViewMode?.(next,{targetNodeId:id});
    });
    panel.prepend(bar);
  }
  add(document.getElementById('knowledgeRelationPage'),'knowledge_graph');
  add(document.getElementById('knowledgeTreePage'),'knowledge_tree');
})();
