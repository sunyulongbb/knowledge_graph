(function(){
  const clean=value=>String(value||'').replace(/^entity\//,'');
  function relationElements(data,center){
    const nodes=new Map((data.nodes||[]).filter(Boolean).map(node=>[clean(node.id||node._id),node]));
    const colors=['#6385d6','#5f9d87','#b184c5','#d0a05d','#ca7c88','#639faf'];
    const groups=new Map();
    const appearance=node=>{
      const group=String(node.typeLabel||node.type||'\u77e5\u8bc6');
      if(!groups.has(group)){const hash=Array.from(group).reduce((value,char)=>(Math.imul(value,31)+char.codePointAt(0))>>>0,0);groups.set(group,colors[hash%colors.length]);}
      const image=(window.homeKnowledgeMediaViewer?.collectMedia(node)||[]).find(item=>item.kind==='image')?.url||'';
      return {group,color:groups.get(group),image};
    };
    return [...Array.from(nodes,([id,node])=>({data:{id,label:node.name||node.label||id,description:node.description||'',center:id===clean(center),...appearance(node)}})),
      ...(data.edges||[]).filter(edge=>nodes.has(clean(edge.source))&&nodes.has(clean(edge.target))).map((edge,index)=>({data:{id:'relation-edge-'+JSON.stringify([clean(edge.source),clean(edge.target),edge.id||edge.type||'',edge.label||edge.property_name||edge.type||'']),source:clean(edge.source),target:clean(edge.target),label:edge.label||edge.property_name||edge.type||'关联'}}))];
  }
  function expansionPositions(anchor,sizes,occupied){
    const boxes=occupied.filter(box=>[box.x1,box.x2,box.y1,box.y2].every(Number.isFinite)).map(box=>({...box}));
    return sizes.map(size=>{
      const halfWidth=Math.max(90,size.width/2)+18,halfHeight=Math.max(85,size.height/2)+18;
      for(let ring=0;;ring++){
        const radius=190+ring*85,steps=24+ring*8;
        for(let step=0;step<steps;step++){
          const angle=step*2*Math.PI/steps+ring*.37;
          const position={x:anchor.x+Math.cos(angle)*radius,y:anchor.y+Math.sin(angle)*radius};
          const box={x1:position.x-halfWidth,x2:position.x+halfWidth,y1:position.y-halfHeight,y2:position.y+halfHeight};
          if(boxes.some(other=>box.x1<other.x2&&box.x2>other.x1&&box.y1<other.y2&&box.y2>other.y1))continue;
          boxes.push(box);return {position,box};
        }
      }
    });
  }
  const panel=document.createElement('section');panel.id='knowledgeRelationPage';
  document.getElementById('applicationHomePanel').append(panel);
  panel.innerHTML='<header class="relation-page-heading"><button type="button" data-back class="btn">← 返回</button><div><h1>知识关联关系图</h1><p data-status role="status"></p></div><div class="relation-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-find placeholder="\u67e5\u627e\u56fe\u4e2d\u77e5\u8bc6" aria-label="\u67e5\u627e\u56fe\u4e2d\u77e5\u8bc6"></div><select data-layout aria-label="\u5173\u7cfb\u56fe\u5e03\u5c40"><option value="cose">\u529b\u5bfc\u5411</option><option value="dagre">\u6a2a\u5411\u5206\u5c42</option><option value="dagre-tb">\u7eb5\u5411\u5206\u5c42</option><option value="concentric">\u540c\u5fc3\u73af</option><option value="circle">\u5706\u5f62</option><option value="breadthfirst">\u5c42\u7ea7\u6811</option><option value="grid">\u7f51\u683c</option></select><button type="button" class="btn" data-fit>适应画布</button><button type="button" class="btn" data-toggle-detail aria-expanded="true" aria-controls="relationDetailPanel">\u6536\u8d77\u8be6\u60c5</button><button type="button" class="btn" data-retry>重新加载</button></header><div class="relation-page-body"><div class="relation-canvas-wrap"><div class="relation-page-canvas" role="region" aria-label="知识关联关系图，可拖动和缩放"></div><div class="relation-legend"></div><div class="relation-zoom"><button type="button" data-zoom="1.2" aria-label="\u653e\u5927">+</button><button type="button" data-zoom="0.8333" aria-label="\u7f29\u5c0f">-</button></div></div><aside id="relationDetailPanel" class="relation-page-inspector"><div class="relation-detail-host"></div><div class="relation-detail-actions"><button type="button" class="btn" data-detail>\u5b8c\u6574\u8be6\u60c5</button><button type="button" class="btn" data-expand>\u5c55\u5f00\u5173\u8054</button></div></aside></div>';
  const status=panel.querySelector('[data-status]'),inspector=panel.querySelector('aside'),canvas=panel.querySelector('.relation-page-canvas');
  const searchInput=panel.querySelector('[data-find]'),searchHost=panel.querySelector('.relation-search');
  const searchResults=document.createElement('div'),searchStatus=document.createElement('span');
  searchResults.className='relation-search-results';searchResults.id='relationSearchResults';searchResults.hidden=true;
  searchResults.setAttribute('role','listbox');searchResults.setAttribute('aria-label','图中知识搜索结果');
  searchStatus.className='relation-search-status';searchStatus.setAttribute('data-find-status','');searchStatus.setAttribute('role','status');
  searchInput.setAttribute('role','combobox');searchInput.setAttribute('aria-controls',searchResults.id);searchInput.setAttribute('aria-expanded','false');
  searchHost.append(searchResults);searchHost.append(searchStatus);
  const canvasState=document.createElement('div'),canvasStateText=document.createElement('p'),canvasStateRetry=document.createElement('button');
  canvasState.className='relation-canvas-state';canvasState.hidden=true;canvasState.setAttribute('role','status');
  canvasStateText.className='relation-canvas-state-text';canvasStateRetry.type='button';canvasStateRetry.textContent='重新加载';
  canvasStateRetry.onclick=()=>window.loadKnowledgeRelation(current);
  canvasState.append(canvasStateText);canvasState.append(canvasStateRetry);
  panel.querySelector('.relation-canvas-wrap').append(canvasState);
  let cy=null,controller,version=0,current='',selected='',returnView='app_home',returnNode='',resize=null;
  let searchMatches=[],activeSearch=-1;

  function setCanvasState(kind,message=''){
    canvasState.hidden=kind==='ready';canvasState.dataset.state=kind;canvasStateText.textContent=message;
    canvasStateRetry.hidden=kind!=='error';canvas.setAttribute('aria-busy',String(kind==='loading'));
  }
  function dismissSearch(clear=false){
    searchResults.hidden=true;searchInput.setAttribute('aria-expanded','false');searchInput.removeAttribute?.('aria-activedescendant');
    activeSearch=-1;
    if(clear){searchInput.value='';searchStatus.textContent='';searchMatches=[];}
  }
  function activateSearch(index){
    if(!searchMatches.length)return;
    activeSearch=(index+searchMatches.length)%searchMatches.length;
    Array.from(searchResults.children).forEach((item,i)=>item.setAttribute('aria-selected',String(i===activeSearch)));
    searchInput.setAttribute('aria-activedescendant','relationSearchResult-'+activeSearch);
    searchResults.children[activeSearch]?.scrollIntoView?.({block:'nearest'});
  }
  function chooseSearch(index){
    const node=searchMatches[index];if(!node||node.removed())return;
    dismissSearch(true);select(node.data());searchInput.blur?.();
  }
  function renderSearch(){
    const query=searchInput.value.trim().toLocaleLowerCase();
    searchResults.replaceChildren();searchMatches=[];activeSearch=-1;
    if(!cy||!query){dismissSearch();searchStatus.textContent='';highlight(selected);return;}
    const matches=cy.nodes().filter(node=>String(node.data('label')||'').toLocaleLowerCase().includes(query)||node.id().toLocaleLowerCase().includes(query));
    cy.elements().removeClass('is-dimmed is-neighbor');
    if(matches.length){
      const nearby=matches.length<=3?matches.closedNeighborhood():matches;
      cy.elements().not(nearby).addClass('is-dimmed');matches.addClass('is-neighbor');
    }
    searchStatus.textContent=matches.length?`找到 ${matches.length} 个知识 · 选择结果可定位`:'图中没有匹配的知识';
    searchMatches=Array.from(matches).slice(0,8);
    if(!searchMatches.length){const empty=document.createElement('p');empty.textContent='没有匹配结果';searchResults.append(empty);}
    searchMatches.forEach((node,index)=>{
      const item=document.createElement('button');item.type='button';item.id='relationSearchResult-'+index;
      item.setAttribute('role','option');item.setAttribute('aria-selected','false');
      const name=document.createElement('strong'),kind=document.createElement('small');
      name.textContent=node.data('label')||node.id();kind.textContent=node.data('group')||node.id();
      item.append(name);item.append(kind);item.onclick=()=>chooseSearch(index);
      searchResults.append(item);
    });
    searchResults.hidden=false;searchInput.setAttribute('aria-expanded','true');
    if(searchMatches.length)activateSearch(0);
  }

  let detailsCollapsed=false;
  const expanded=new Set(),expanding=new Set(),relationCache=new Map();
  function layoutOptions(name,animate=false){return {name:name==='dagre-tb'?'dagre':name,animate,animationDuration:450,padding:70,rankDir:name==='dagre-tb'?'TB':'LR',nodeSep:55,rankSep:180,edgeSep:28,nodeDimensionsIncludeLabels:true,concentric:node=>node.data('center')?100:node.degree(),levelWidth:()=>2,minNodeSpacing:80,nodeRepulsion:()=>38000,idealEdgeLength:()=>180,randomize:name==='cose'};}
  function highlight(id){if(!cy)return;cy.elements().removeClass('is-neighbor is-dimmed');if(!id)return;const node=cy.nodes().filter(item=>item.id()===id);if(!node.length)return;const neighborhood=node.closedNeighborhood();cy.elements().not(neighborhood).addClass('is-dimmed');neighborhood.addClass('is-neighbor');}

  function centerSelection(id){
    if(!cy)return;
    const node=cy.nodes().filter(item=>item.id()===id);if(!node.length)return;
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    cy.stop();
    const point=node.position(),zoom=cy.zoom();
    const pan={x:cy.width()/2-point.x*zoom,y:cy.height()/2-point.y*zoom};
    if(reduced)cy.pan(pan);else cy.animate({pan,duration:350,easing:'ease-in-out-cubic'});
  }
  function showSharedDetail(id){
    if(detailsCollapsed)return;
    const viewer=window.homeKnowledgeMediaViewer;if(!viewer)return;
    const nodes=cy?cy.nodes().map(node=>({id:node.id(),name:node.data('label')})):(relationCache.get(current)?.nodes||[]);
    viewer.open(id,{nodes,category:'\u5173\u8054\u77e5\u8bc6',page:{host:panel.querySelector('.relation-detail-host'),mode:'relation',onCollapse:()=>setDetailsCollapsed(true),onNodeChange(nodeId){
      if(nodeId===selected||!cy)return;const node=cy.getElementById(nodeId);if(node.empty())return;select(node.data(),false);void expandNode(nodeId);
    }}});
  }
  function updateExpandAction(){
    const button=panel.querySelector('[data-expand]');
    const busy=expanding.has(selected),done=expanded.has(selected);
    button.disabled=!cy||!selected||busy||done;
    button.textContent=busy?'正在展开关联…':done?'关联已展开':'展开关联';
  }
  function select(data,preview=true){
    selected=data.id;dismissSearch(true);
    if(cy){
      cy.nodes(':selected').unselect?.();
      const node=cy.nodes().filter(item=>item.id()===data.id);
      if(node.length)node.select();
      highlight(data.id);centerSelection(data.id);
    }
    updateExpandAction();
    if(preview)showSharedDetail(data.id);
  }
  window.closeKnowledgeRelation=()=>{version++;if(window.homeKnowledgeMediaViewer?.isRelation?.())window.homeKnowledgeMediaViewer.close();controller?.abort();resize?.disconnect();resize=null;cy?.destroy();cy=null;expanded.clear();expanding.clear();relationCache.clear();};
  window.openKnowledgeRelation=(id)=>{
    if(window.kbViewMode!=='knowledge_graph'){returnView=window.kbViewMode||'app_home';returnNode=new URLSearchParams(location.hash.slice(1)).get('node')||'';}
    window.setViewMode('knowledge_graph',{targetNodeId:clean(id)});
  };
  function refreshGraphSummary(){
    if(!cy)return;
    status.textContent=`${cy.nodes().length} \u4e2a\u77e5\u8bc6 · ${cy.edges().length} \u6761\u5173\u7cfb · ${expanded.size} \u4e2a\u8282\u70b9\u5df2\u5c55\u5f00`;
  }
  async function expandNode(id,onlyId=''){
    if(!cy||expanding.has(id))return;
    if(expanded.has(id)&&!onlyId)return;
    const token=version,graph=cy;expanding.add(id);updateExpandAction();
    status.textContent='\u6b63\u5728\u52a0\u8f7d\u5173\u8054\u2026';
    try{
      let data=relationCache.get(id);
      if(!data){
        const url=new URL('/api/kb/node/graph',location.origin),db=window.getCurrentDbParam();if(db)url.searchParams.set('db',db);url.searchParams.set('id',id);url.searchParams.set('direction','both');
        const response=await fetch(url,{signal:controller.signal});data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||`\u52a0\u8f7d\u5931\u8d25 (${response.status})`);
      }
      if(token!==version||graph!==cy)return;
      relationCache.set(id,data);
      const incoming=relationElements(data,current),newNodes=incoming.filter(item=>!item.data.source&&graph.getElementById(item.data.id).empty());
      const anchor=graph.getElementById(id).position();
      // Reserve final positions too, so concurrent expansions cannot occupy an animation's destination.
      const occupied=graph.nodes().map(node=>node.scratch('relationReservedBox')||node.boundingBox({includeLabels:true,includeOverlays:false}));
      graph.batch(()=>{
        for(const item of newNodes)graph.add({...item,position:{x:anchor.x,y:anchor.y}});
        for(const item of incoming.filter(item=>item.data.source))if(graph.getElementById(item.data.id).empty())graph.add(item);
      });
      const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const sizes=newNodes.map(item=>{const node=graph.getElementById(item.data.id),box=node.boundingBox({includeLabels:true,includeOverlays:false}),point=node.position();return {width:2*Math.max(Math.abs(box.x1-point.x),Math.abs(box.x2-point.x)),height:2*Math.max(Math.abs(box.y1-point.y),Math.abs(box.y2-point.y))};});
      const placements=expansionPositions(anchor,sizes,occupied);
      newNodes.forEach((item,index)=>{
        const {position,box}=placements[index],node=graph.getElementById(item.data.id);
        node.scratch('relationReservedBox',box);
        const complete=()=>{node.removeScratch('relationReservedBox');};
        if(reduced){node.position(position);complete();}else node.animate({position,duration:450,complete});

      });
      expanded.add(id);graph.getElementById(id).addClass('is-expanded');highlight(selected);refreshGraphSummary();
      if(window.homeKnowledgeMediaViewer?.isRelation?.())window.homeKnowledgeMediaViewer.updateFeed?.(graph.nodes().map(node=>({id:node.id(),name:node.data('label')})));
      if(searchInput.value.trim())renderSearch();
      const legend=panel.querySelector('.relation-legend'),seen=new Set(Array.from(legend.children).map(item=>item.textContent));
      for(const item of newNodes)if(!seen.has(item.data.group)){seen.add(item.data.group);const label=document.createElement('span');label.textContent=item.data.group;label.style.setProperty('--legend-color',item.data.color);legend.append(label);}
    }catch(error){if(token===version&&error.name!=='AbortError')status.textContent=error.message;}
    finally{if(token===version){expanding.delete(id);updateExpandAction();}}
  }
  window.loadKnowledgeRelation=async function(id=''){
    id=clean(id||new URLSearchParams(location.hash.slice(1)).get('node'));
    window.closeKnowledgeRelation();const token=version;current=id;selected='';
    panel.querySelector('.relation-legend').replaceChildren();dismissSearch(true);updateExpandAction();
    if(!id){status.textContent='请从知识卡片的关系图按钮进入。';setCanvasState('empty',status.textContent);return;}
    status.textContent='正在加载关联知识…';setCanvasState('loading',status.textContent);controller=new AbortController();
    try{
      const url=new URL('/api/kb/node/graph',location.origin),db=window.getCurrentDbParam();if(db)url.searchParams.set('db',db);url.searchParams.set('id',id);url.searchParams.set('direction','both');
      const response=await fetch(url,{signal:controller.signal});const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||`加载失败（${response.status}）`);if(token!==version)return;
      relationCache.set(id,data);
      const elements=relationElements(data,id),nodes=elements.filter(item=>!item.data.source);
      if(!nodes.length){status.textContent='知识不存在或无权访问。';setCanvasState('empty',status.textContent);return;}
      status.textContent=`${nodes.length} 个知识 · ${elements.length-nodes.length} 条关系${elements.length===nodes.length?' · 暂无关联关系':''}`;
      select((nodes.find(item=>item.data.id===id)||nodes[0]).data);

      if(typeof window.cytoscape!=='function')throw Error('图谱组件未加载，请刷新重试');
      const css=getComputedStyle(panel),fg=css.getPropertyValue('--fg').trim()||'#243443',accent=css.getPropertyValue('--accent').trim()||'#527e71',surface=css.getPropertyValue('--surface-0').trim()||'#fff';
      const kinds=new Map(nodes.map(item=>[item.data.group,item.data.color]));
      for(const [group,color] of kinds){const legend=document.createElement('span');legend.textContent=group;legend.style.setProperty('--legend-color',color);panel.querySelector('.relation-legend').append(legend);}
      cy=window.cytoscape({container:canvas,elements, minZoom:.15,maxZoom:4,wheelSensitivity:.18,style:[
        {selector:'node',style:{label:'data(label)','background-color':'data(color)',color:fg,width:68,height:68,'font-size':12,'font-family':'sans-serif','text-valign':'bottom','text-margin-y':12,'text-wrap':'wrap','text-max-width':140,'border-width':3,'border-color':surface,'text-background-color':surface,'text-background-opacity':.95,'text-background-padding':4,'transition-property':'opacity, border-width','transition-duration':'180ms'}},
        {selector:'node[image != ""]',style:{'background-image':'data(image)','background-fit':'cover'}},
        {selector:'node[?center]',style:{width:84,height:84,'border-width':5,'border-color':accent,'font-weight':700,'font-size':14,'underlay-color':accent,'underlay-opacity':.12,'underlay-padding':10}},
        {selector:'node.is-expanded',style:{'border-style':'double','border-width':6}},
        {selector:'node:selected',style:{'border-color':accent,'border-width':5,'underlay-color':accent,'underlay-opacity':.12,'underlay-padding':8}},
        {selector:'edge',style:{label:'data(label)',width:1.8,'line-color':'#94a3b8','target-arrow-color':'#a5b4c6','target-arrow-shape':'triangle','arrow-scale':.8,'curve-style':'bezier','control-point-step-size':55,'font-size':10,color:fg,'text-background-color':surface,'text-background-opacity':1,'text-background-padding':5,'text-background-shape':'roundrectangle','text-rotation':'none','source-distance-from-node':5,'target-distance-from-node':7,'transition-property':'opacity','transition-duration':'180ms'}},
        {selector:'.is-dimmed',style:{opacity:.45}},
        {selector:'edge.is-neighbor',style:{'line-color':accent,'target-arrow-color':accent,width:2.5}}
      ],layout:layoutOptions(panel.querySelector('[data-layout]').value||'cose')});
      if(typeof ResizeObserver==='function'){resize=new ResizeObserver(()=>{cy?.resize();});resize.observe(canvas);}
      expanded.add(id);
      select((nodes.find(item=>item.data.id===id)||nodes[0]).data,false);
      setCanvasState('ready');
      cy.on('grab','node',event=>{event.target.stop();event.target.removeScratch('relationReservedBox');});
      cy.on('tap','node',event=>{select(event.target.data());void expandNode(event.target.data().id);});
      cy.on('dbltap','node',event=>{void expandNode(event.target.data().id);});
    }catch(error){if(token===version&&error.name!=='AbortError'){status.textContent=error.message;setCanvasState('error',error.message);}}
  };
  function setDetailsCollapsed(collapsed){
    detailsCollapsed=collapsed;
    panel.classList.toggle('is-detail-collapsed',detailsCollapsed);
    const button=panel.querySelector('[data-toggle-detail]');
    button.textContent=detailsCollapsed?'\u5c55\u5f00\u8be6\u60c5':'\u6536\u8d77\u8be6\u60c5';
    button.setAttribute('aria-expanded',String(!detailsCollapsed));
    if(detailsCollapsed){
      inspector.querySelectorAll('video').forEach(video=>video.pause());
      if(inspector.contains?.(document.activeElement))button.focus?.();
    }
    else if(selected)showSharedDetail(selected);
    cy?.resize();
  }
  panel.querySelector('[data-toggle-detail]').onclick=()=>setDetailsCollapsed(!detailsCollapsed);
  panel.querySelector('[data-layout]').onchange=event=>cy?.layout(layoutOptions(event.target.value,!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)).run();
  searchInput.oninput=renderSearch;
  searchInput.onfocus=()=>{if(searchInput.value.trim())renderSearch();};
  searchInput.onkeydown=event=>{
    if(event.isComposing)return;
    if(event.key==='Escape'){
      dismissSearch(true);highlight(selected);searchInput.blur?.();event.stopPropagation();return;
    }
    if(searchResults.hidden||!searchMatches.length)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();activateSearch(activeSearch+(event.key==='ArrowDown'?1:-1));
    }else if(event.key==='Enter'){
      event.preventDefault();chooseSearch(activeSearch<0?0:activeSearch);
    }
  };
  document.addEventListener('pointerdown',event=>{
    if(!searchHost.contains?.(event.target))dismissSearch();
  });
  panel.querySelectorAll('[data-zoom]').forEach(button=>button.onclick=()=>{if(cy)cy.zoom({level:cy.zoom()*Number(button.dataset.zoom),renderedPosition:{x:canvas.clientWidth/2,y:canvas.clientHeight/2}});});
  panel.querySelector('[data-back]').onclick=()=>window.setViewMode(returnView,{targetNodeId:returnNode});
  panel.querySelector('[data-fit]').onclick=()=>cy?.fit(undefined,65);
  panel.querySelector('[data-retry]').onclick=()=>window.loadKnowledgeRelation(current);
  panel.querySelector('[data-detail]').onclick=()=>{if(selected)window.setViewMode('knowledge_detail',{targetNodeId:selected});};
  panel.querySelector('[data-expand]').onclick=()=>{if(selected)void expandNode(selected);};
  window.addEventListener('kb-auth-change',()=>{window.closeKnowledgeRelation();if(window.kbViewMode==='knowledge_graph')void window.loadKnowledgeRelation(current);});
  if(window.kbViewMode==='knowledge_graph')void window.loadKnowledgeRelation();
})();
