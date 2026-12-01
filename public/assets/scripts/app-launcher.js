(function(){
  window.initializeAppLauncher = (dialog,grid,status) => {
    const key = `kb:app-launcher:${window.authUser?.id || 'guest'}`;
    let layout; try { layout=JSON.parse(localStorage.getItem(key)||'null'); } catch {}
    layout = layout && Array.isArray(layout.order) ? layout : {order:[],groups:{}};
    const cards = Array.from(grid.querySelectorAll('[data-application-id]'));
    const ids = cards.map(card=>card.dataset.applicationId);
    layout.order = [...new Set([...layout.order.filter(id=>ids.includes(id)),...ids])];
    const persist = () => { try { localStorage.setItem(key,JSON.stringify(layout)); } catch { status.textContent='浏览器无法保存布局'; } };
    const bar=document.createElement('div');bar.className='launcher-toolbar';
    const edit=document.createElement('button');edit.type='button';edit.textContent='整理应用';
    const groupInput=document.createElement('input');groupInput.placeholder='输入分组名称';groupInput.setAttribute('aria-label','分组名称');groupInput.maxLength=30;
    const group=document.createElement('button');group.type='button';group.textContent='移入分组';
    const ungroup=document.createElement('button');ungroup.type='button';ungroup.textContent='移出分组';
    const hint=document.createElement('small');hint.textContent='长按图标整理 · 拖动排序 · 选择多个应用后分组';
    bar.append(edit,groupInput,group,ungroup);grid.before(bar);
    let editing=false;const selected=new Set();
    function mode(value){editing=value;bar.hidden=true;dialog.classList.toggle('launcher-editing',value);edit.textContent=value?'完成':'整理应用';if(!value){selected.clear();cards.forEach(card=>card.classList.remove('launcher-selected'));}groupInput.hidden=group.hidden=ungroup.hidden=!value;}
    function render(){
      grid.querySelectorAll('.launcher-folder').forEach(folder=>folder.remove());
      const folders=new Map();
      for(const id of layout.order){
        const card=cards.find(item=>item.dataset.applicationId===id);if(!card?.isConnected)continue;
        const name=layout.groups[id];
        if(name){
          let folder=folders.get(name);
          if(!folder){folder=document.createElement('details');folder.className='launcher-folder';folder.open=editing;
            const summary=document.createElement('summary');summary.textContent=name;folder.append(summary);
            const content=document.createElement('div');content.className='launcher-folder-content';folder.append(content);folders.set(name,folder);grid.append(folder);}
          folder.lastElementChild.append(card);
        }else grid.append(card);
      }
    }
    // Keep app cards alive when rebuilding folder shells.
    function redraw(){cards.forEach(card=>{if(card.isConnected)grid.append(card);});render();persist();}
    edit.onclick=()=>{mode(!editing);redraw();};
    group.onclick=()=>{const name=groupInput.value.trim();if(!name||!selected.size){status.textContent='请选择应用并填写分组名称';return;}selected.forEach(id=>layout.groups[id]=name);redraw();status.textContent='分组已保存';};
    ungroup.onclick=()=>{selected.forEach(id=>delete layout.groups[id]);redraw();};
    let gesture=null, timer=null, suppress=false;
    const clear=()=>{clearTimeout(timer);timer=null;};
    const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
    function lift(){
      if(!gesture||gesture.ghost)return;
      const rect=gesture.card.getBoundingClientRect();
      const ghost=gesture.card.cloneNode(true);ghost.removeAttribute('data-application-id');ghost.className='app-logo-switcher-card launcher-drag-ghost';ghost.setAttribute('aria-hidden','true');ghost.inert=true;
      Object.assign(ghost.style,{position:'fixed',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',margin:'0',pointerEvents:'none',zIndex:'1000'});
      dialog.append(ghost);gesture.ghost=ghost;gesture.rect=rect;gesture.card.classList.add('launcher-drag-slot');
      if(!reduced())ghost.animate([{scale:'.98'},{scale:'1.08'}],{duration:200,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'});
      grid.setPointerCapture(gesture.pointer);
    }
    grid.addEventListener('pointerdown',event=>{
      const card=event.target.closest('.app-logo-switcher-item')?.closest('[data-application-id]');if(!card||event.button!==0||gesture)return;
      gesture={card,x:event.clientX,y:event.clientY,pointer:event.pointerId,drag:false,lastTarget:null,lastMove:0};
      timer=setTimeout(()=>{mode(true);suppress=true;lift();},450);
      if(editing)event.preventDefault();
    });
    grid.addEventListener('pointermove',event=>{
      if(!gesture||event.pointerId!==gesture.pointer)return;
      const distance=Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y);
      if(distance<6)return;
      clear();if(!editing){gesture=null;return;}
      lift();gesture.drag=true;suppress=true;event.preventDefault();
      gesture.ghost.style.translate=`${event.clientX-gesture.x}px ${event.clientY-gesture.y}px`;
      const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-application-id]');
      if(!target||target===gesture.card||target.parentElement!==gesture.card.parentElement||performance.now()-gesture.lastMove<160)return;
      const bounds=target.getBoundingClientRect();
      if(Math.abs(event.clientX-(bounds.left+bounds.width/2))>bounds.width*.42||Math.abs(event.clientY-(bounds.top+bounds.height/2))>bounds.height*.45)return;
      gesture.lastMove=performance.now();
      const positions=new Map(cards.filter(card=>card.isConnected).map(card=>[card,card.getBoundingClientRect()]));
      const siblings=Array.from(target.parentElement.children);const after=siblings.indexOf(gesture.card)<siblings.indexOf(target);
      if(after)target.after(gesture.card);else target.before(gesture.card);
      const id=gesture.card.dataset.applicationId,to=target.dataset.applicationId;layout.order=layout.order.filter(value=>value!==id);layout.order.splice(layout.order.indexOf(to)+(after?1:0),0,id);
      if(!reduced())for(const [card,before]of positions){if(card===gesture.card)continue;const end=card.getBoundingClientRect();const dx=before.left-end.left,dy=before.top-end.top;if(dx||dy){card.getAnimations().forEach(animation=>animation.cancel());card.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'translate(0,0)'}],{duration:320,easing:'cubic-bezier(.22,1,.36,1)'});}}
      persist();
    });
    const release=()=>{
      clear();const item=gesture;gesture=null;
      if(item){
        if(grid.hasPointerCapture(item.pointer))grid.releasePointerCapture(item.pointer);
        if(item.ghost){
          const end=item.card.getBoundingClientRect();const start=item.ghost.getBoundingClientRect();
          item.ghost.getAnimations().forEach(animation=>animation.cancel());
          Object.assign(item.ghost.style,{left:start.left+'px',top:start.top+'px',translate:'none',scale:'1'});
          const finish=()=>{item.ghost.remove();item.card.classList.remove('launcher-drag-slot');};
          if(reduced())finish();else item.ghost.animate([{transform:'translate(0,0)',opacity:1},{transform:`translate(${end.left-start.left}px,${end.top-start.top}px)`,opacity:.9}],{duration:260,easing:'cubic-bezier(.22,1,.36,1)'}).finished.then(finish,finish);
        }
      }
      setTimeout(()=>suppress=false,80);
    };
    grid.addEventListener('pointerup',release);grid.addEventListener('pointercancel',release);grid.addEventListener('lostpointercapture',()=>{if(gesture)release();});
    grid.addEventListener('pointerleave',()=>{if(!editing){clear();gesture=null;}});
    grid.addEventListener('click',event=>{
      const card=event.target.closest('[data-application-id]');if(!card)return;
      if(suppress){event.preventDefault();event.stopImmediatePropagation();return;}
      if(editing&&!event.target.closest('input,.app-logo-switcher-remove,.app-logo-switcher-upload,.app-logo-switcher-label')){event.preventDefault();event.stopImmediatePropagation();const id=card.dataset.applicationId;if(selected.has(id))selected.delete(id);else selected.add(id);card.classList.toggle('launcher-selected',selected.has(id));}
    },true);
    grid.addEventListener('dblclick',event=>{if(editing){event.preventDefault();event.stopImmediatePropagation();}},true);
    grid.addEventListener('keydown',event=>{
      if(!editing||!event.altKey||!['ArrowLeft','ArrowRight'].includes(event.key))return;
      const card=event.target.closest('[data-application-id]');if(!card)return;event.preventDefault();
      const i=layout.order.indexOf(card.dataset.applicationId),j=i+(event.key==='ArrowLeft'?-1:1);if(j>=0&&j<layout.order.length){[layout.order[i],layout.order[j]]=[layout.order[j],layout.order[i]];redraw();card.querySelector('button')?.focus();}
    });
    dialog.addEventListener('click',event=>{if(editing&&!event.target.closest('.app-logo-switcher-card,.launcher-folder,button,input')){mode(false);redraw();}});
    dialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&editing){event.preventDefault();mode(false);redraw();}});
    mode(false);render();persist();
  };
})();
