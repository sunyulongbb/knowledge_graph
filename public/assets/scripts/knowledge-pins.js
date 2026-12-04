(function(){
  let items=[],database='',sequence=0;
  let exploreScope=null;
  let homeScope=null;
  const matchesScope=(item,scope)=>!scope||(item.categoryIds||item.categories||item.class_ids||[]).some(id=>scope.has(typeof id==='object'?id.id:id));
  function render(feed=document.querySelector('#applicationHomePanel .is-for-you-feed'),visible=items.filter(item=>matchesScope(item,homeScope))){
    if(!feed)return;
    feed.querySelectorAll('.knowledge-pinned-strip').forEach(node=>node.remove());
    if(!visible.length||database!==(window.getCurrentDbParam?.()||'default'))return;
    const section=document.createElement('section');section.className='knowledge-pinned-strip';section.setAttribute('aria-label','置顶知识');
    const row=document.createElement('div');row.className='knowledge-pinned-track';
    let drag=null,suppressClick=false;
    row.addEventListener('dragstart',event=>event.preventDefault());
    row.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='mouse'||event.button!==0)return;
      drag={id:event.pointerId,x:event.clientX,left:row.scrollLeft,moved:false};
    });
    row.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      const dx=event.clientX-drag.x;
      if(!drag.moved&&Math.abs(dx)<5)return;
      if(!drag.moved){drag.moved=true;suppressClick=true;row.classList.add('is-dragging');row.setPointerCapture(event.pointerId);}
      event.preventDefault();row.scrollLeft=drag.left-dx;
    });
    const endDrag=()=>{
      if(!drag)return;const id=drag.id;drag=null;row.classList.remove('is-dragging');
      if(row.hasPointerCapture(id))row.releasePointerCapture(id);
      setTimeout(()=>suppressClick=false,0);
    };
    row.addEventListener('pointerup',endDrag);row.addEventListener('pointercancel',endDrag);row.addEventListener('lostpointercapture',endDrag);
    row.addEventListener('pointerleave',()=>{if(drag&&!drag.moved)drag=null;});
    row.addEventListener('click',event=>{if(suppressClick){event.preventDefault();event.stopImmediatePropagation();}},true);
    visible.forEach(item=>{const button=document.createElement('button');button.type='button';const name=item.name||item.label||'未命名知识';button.title=name;const circle=document.createElement('span');circle.className='knowledge-pinned-cover';circle.textContent=Array.from(name).slice(0,2).join('');
      let images=item.images;try{if(typeof images==='string')images=JSON.parse(images);}catch{}
      const cover=item.cover||(Array.isArray(images)?images[0]:'')||item.image;
      if(typeof cover==='string'&&cover){try{const url=new URL(cover,location.origin);if(['http:','https:'].includes(url.protocol)){const img=document.createElement('img');img.src=url.href;img.alt='';img.loading='lazy';img.onerror=()=>img.remove();circle.append(img);}}catch{}}
      const title=document.createElement('strong');title.textContent=name;button.append(circle,title);button.onclick=()=>window.setViewMode('knowledge_detail',{targetNodeId:item.id||item._id});row.append(button);
    });
    section.append(row);feed.prepend(section);
  }
  function renderExplore(){
    const host=document.getElementById('exploreKnowledgePins');if(!host)return;
    const scope=exploreScope;
    render(host,items.filter(item=>!scope|| (item.categoryIds||item.categories||item.class_ids||[]).some(id=>scope.has(typeof id==='object'?id.id:id))));
  }
  window.renderExploreKnowledgePins=(selected,rows)=>{
    exploreScope=selected?new Set([selected]):null;
    if(exploreScope){let changed=true;while(changed){changed=false;for(const row of rows)if(exploreScope.has(row.parent_id||row.parent)&&!exploreScope.has(row.id)){exploreScope.add(row.id);changed=true;}}}
    if(database!==(window.getCurrentDbParam?.()||'default'))void load();else renderExplore();
  };
  window.filterHomeKnowledgePins=(selected,rows)=>{
    homeScope=selected?new Set([selected]):null;
    if(homeScope){let changed=true;while(changed){changed=false;for(const row of rows)if(homeScope.has(row.parent_id||row.parent)&&!homeScope.has(row.id)){homeScope.add(row.id);changed=true;}}}
    if(database!==(window.getCurrentDbParam?.()||'default'))void load();else render();
  };
  async function load(){const token=++sequence;database=window.getCurrentDbParam?.()||'default';const db=database;items=[];try{const response=await fetch('/api/kb/knowledge-pins?db='+encodeURIComponent(db));if(!response.ok)return;const data=await response.json();if(token!==sequence)return;items=data.items||[];render();renderExplore();}catch{}}
  let timer;new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>{if(document.querySelector('#applicationHomePanel .is-for-you-feed')&&!document.querySelector('#applicationHomePanel .is-for-you-feed .knowledge-pinned-strip')){if(database!==(window.getCurrentDbParam?.()||'default'))void load();else render();}},100);}).observe(document.getElementById('appHomeContent'),{childList:true,subtree:true});
  window.addEventListener('kb:knowledge-pins-updated',load);window.addEventListener('kb-auth-change',load);void load();
})();
