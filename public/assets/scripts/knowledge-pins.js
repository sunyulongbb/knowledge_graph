(function(){
  let items=[],database='',sequence=0;
  let exploreScope=null;
  let homeScope=null;
  let viewer=null;
  function openPinned(visible,start){
    if(!viewer){viewer=document.createElement('dialog');viewer.className='knowledge-pinned-viewer';viewer.innerHTML='<button type="button" class="pin-viewer-close" aria-label="关闭">×</button><div class="pin-viewer-stage"><button type="button" class="pin-viewer-arrow" data-step="-1" aria-label="上一个">‹</button><div class="pin-viewer-preview" data-preview="-1"></div><article class="pin-viewer-current"></article><div class="pin-viewer-preview" data-preview="1"></div><button type="button" class="pin-viewer-arrow" data-step="1" aria-label="下一个">›</button></div>';document.body.append(viewer);viewer.querySelector('.pin-viewer-close').onclick=()=>viewer.close();viewer.addEventListener('click',event=>{if(event.target===viewer)viewer.close()});}
    let index=start;
    const media=item=>{const found=window.homeKnowledgeMediaViewer?.collectMedia?.(item)||[];const first=found.find(entry=>entry.kind==='video'||entry.kind==='image');return first?{url:first.url,video:first.kind==='video'}:{url:item.cover||item.image||'',video:false}};
    const fill=(host,item,active)=>{host.replaceChildren();if(!item)return;const asset=media(item),frame=document.createElement('div');frame.className='pin-viewer-media';if(asset.url){const element=document.createElement(asset.video?'video':'img');element.src=asset.url;if(asset.video){element.controls=active;element.autoplay=active;element.muted=true;element.playsInline=true}else element.alt='';frame.append(element)}else frame.textContent=item.name||item.label||'置顶知识';const caption=document.createElement('div');caption.className='pin-viewer-caption';caption.textContent=item.name||item.label||'置顶知识';host.append(frame,caption);if(active){const link=document.createElement('button');link.type='button';link.className='pin-viewer-detail';link.textContent='查看详情';link.onclick=()=>{viewer.close();window.setViewMode('knowledge_detail',{targetNodeId:item.id||item._id})};host.append(link)}};
    const show=()=>{fill(viewer.querySelector('.pin-viewer-current'),visible[index],true);for(const offset of [-1,1])fill(viewer.querySelector(`[data-preview="${offset}"]`),visible[index+offset],false);viewer.querySelectorAll('[data-step]').forEach(button=>button.disabled=!visible[index+Number(button.dataset.step)])};
    viewer.querySelectorAll('[data-step]').forEach(button=>button.onclick=()=>{index+=Number(button.dataset.step);show()});viewer.onkeydown=event=>{if(event.key==='ArrowLeft'&&index>0){index--;show()}if(event.key==='ArrowRight'&&index<visible.length-1){index++;show()}};
    show();viewer.showModal();
  }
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
    visible.forEach((item,index)=>{const button=document.createElement('button');button.type='button';const name=item.name||item.label||'未命名知识';button.title=name;const circle=document.createElement('span');circle.className='knowledge-pinned-cover';circle.textContent=Array.from(name).slice(0,2).join('');
      const media=window.homeKnowledgeMediaViewer?.collectMedia?.(item)||[];
      let videos=item.videos;try{if(typeof videos==='string')videos=JSON.parse(videos)}catch{}
      if(media.some(entry=>entry.kind==='video')||Boolean(item.video||item.video_url)||(Array.isArray(videos)&&videos.length>0)){circle.classList.add('has-video');button.setAttribute('aria-label',`${name}，含视频`)}
      let images=item.images;try{if(typeof images==='string')images=JSON.parse(images);}catch{}
      const cover=item.cover||(Array.isArray(images)?images[0]:'')||item.image;
      if(typeof cover==='string'&&cover){try{const url=new URL(cover,location.origin);if(['http:','https:'].includes(url.protocol)){const img=document.createElement('img');img.src=url.href;img.alt='';img.loading='lazy';img.onerror=()=>img.remove();circle.append(img);}}catch{}}
      const title=document.createElement('strong');title.textContent=name;button.append(circle,title);button.onclick=()=>openPinned(visible,index);row.append(button);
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
