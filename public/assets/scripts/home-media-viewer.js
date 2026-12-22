(function () {
  const list = (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value !== 'string' || !value.trim()) return [];
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : [parsed]; } catch { return [value]; }
  };
  function isLocalKnowledgeMedia(value) {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
      const url = new URL(value, window.location.origin);
      return url.origin === window.location.origin && url.pathname.startsWith('/static/uploads/');
    } catch { return false; }
  }
  function collectMedia(node) {
    const result = [], seen = new Set();
    let data = node.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = {}; } }
    data = data && typeof data === 'object' ? data : {};
    const covers = list(node.covers).length ? list(node.covers) : list(data.covers).length ? list(data.covers) : list(node.cover || data.cover);
    for (const [kind, values] of [['video', [...list(node.videos), ...list(node._attr_videos), node.video]], ['image', [...list(node.images), ...list(node._attr_images), node.image]]]) {
      let videoIndex = 0;
      for (const value of values) {
        const url = typeof value === 'string' ? value : value?.url || value?.src || '';
        const cover = kind === 'video' ? covers[videoIndex++] : '';
        const poster = typeof cover === 'string' ? cover : cover?.url || cover?.src || '';
        if (!isLocalKnowledgeMedia(url) || seen.has(kind + url)) continue;
        seen.add(kind + url);
        result.push({ kind, url, ...(kind === 'video' && isLocalKnowledgeMedia(poster) ? { poster } : {}) });
      }
    }
    return result;
  }
  function textPages(text, size = 320) {
    const chars = Array.from(String(text || '暂无详细信息'));
    const pages = [];
    for (let i = 0; i < chars.length; i += size) pages.push(chars.slice(i, i + size).join(''));
    return pages;
  }
  let dialog, refs, node, media = [], mediaIndex = 0, version = 0, requestController;
  let uploadBusy = false;
  let imageDetailsVisible = false;
  let favorited = false;
  let history = [];
  let journey = null;
  let embedded = null;
  let page = null;
  let portrait = null;
  let feed = [], category = '', animations = [], departing = null;
  let scope = '', recent = [], busy = false, wheelAt = 0, wheelSum = 0, touchStart, muted = false;
  let focusBefore, oldOverflow, overlayMode = '', overlayPage = 0, comments = [], liked = false, actionBusy = false;
  const idOf = (item) => String(item?.id || item?._id || '').replace(/^entity\//, '');
  const currentScope = () => window.getCurrentDbParam() || '';
  async function api(path, params = {}, options = {}) {
    const url = new URL(path, location.origin);
    if (scope) url.searchParams.set('db', scope);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
    const response = await fetch(url, { signal: requestController?.signal, ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || `请求失败（${response.status}）`);
    return data;
  }
  const isShorts = () => !!page && page.mode !== 'relation';
  let statusTimer;
  function message(text, transient = false) {
    clearTimeout(statusTimer);
    refs.status.textContent = text;
    if (transient) statusTimer = setTimeout(() => { refs.status.textContent = ''; }, 2200);
  }
  function setToolsOpen(open, focus = false) {
    refs.tools.hidden = isShorts() && !open;
    refs.moreTools.setAttribute('aria-expanded', String(open));
    if (focus) (open ? refs.tools.querySelector('button') : refs.moreTools)?.focus({ preventScroll: true });
  }
  const toolsOpen = () => isShorts() && !refs.tools.hidden;
  let inlineClassification = null;
  async function quickTaxonomy(kind) {
    if (inlineClassification?.open) { const same=inlineClassification.dataset.kind===kind;inlineClassification.close();if(same)return; }
    const targetId = idOf(node);
    const editor = document.createElement('dialog'); editor.className = 'reel-taxonomy-editor reel-taxonomy-inline';editor.dataset.kind=kind;
    const title = document.createElement('h3'); title.textContent = kind === 'category' ? '快速分类' : '打标签';
    const body = document.createElement('div'); body.className = 'reel-taxonomy-body'; body.textContent = '正在加载…';
    const status = document.createElement('p'); status.setAttribute('role','status');
    const footer = document.createElement('div'); footer.className = 'reel-taxonomy-footer';
    const cancel = document.createElement('button'); cancel.type='button'; cancel.className='btn'; cancel.textContent='关闭';
    const save = document.createElement('button'); save.type='button'; save.className='btn primary'; save.textContent='保存'; save.disabled=true;
    footer.append(cancel,save); footer.hidden=true; editor.append(title,body,status,footer); refs.main.append(editor);
    if (isShorts()) title.append(cancel);
    let saving=false, taxonomyTree=null;
    const chosen=new Set();
    let savedCategories=[];
    cancel.onclick=()=>{if(!saving)editor.close();};
    editor.addEventListener('click', event => {
      if (event.target !== editor || saving || kind !== 'category') return;
      const rect=editor.getBoundingClientRect();
      if(event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) editor.close();
    });
    editor.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
    editor.addEventListener('close',()=>{taxonomyTree?.destroy();if(inlineClassification === editor)inlineClassification=null;editor.remove();},{once:true});
    inlineClassification=editor;editor.show();
    editor.addEventListener('wheel',event=>event.stopPropagation(),{passive:true});
    editor.addEventListener('touchmove',event=>event.stopPropagation(),{passive:true});
    editor.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape'&&!saving)editor.close();});
    try {
      const data = await api('/api/kb/node',{id:targetId}); const current=data.node || data;
      if (!editor.open) return;
      if (!current.can_edit && scope !== 'default') throw Error('没有编辑此知识的权限');
      body.replaceChildren();
      let input;
      if(kind==='category') {
        const data=await api('/api/kb/classes',{counts:'0'}); const rows=Array.isArray(data)?data:data.items||[];
        list(current.categoryIds || current.categories || current.class_ids).forEach(value=>chosen.add(String(value.id || value)));
        savedCategories=[...chosen];
        const byId=new Map(rows.map(row=>[String(row.id),{...row,id:String(row.id),children:[]}]));
        const roots=[];
        for(const row of byId.values()) {
          const parent=String(row.parent_id || row.parent || '');
          const seen=new Set([row.id]); let ancestor=parent;
          while(ancestor && byId.has(ancestor) && !seen.has(ancestor)) { seen.add(ancestor); const item=byId.get(ancestor); ancestor=String(item.parent_id || item.parent || ''); }
          if(byId.has(parent) && !(ancestor && seen.has(ancestor))) byId.get(parent).children.push(row); else roots.push(row);
        }
        const treeHost=document.createElement('div'); treeHost.className='reel-class-tree'; body.append(treeHost);
        if(!editor.open)return;
        const nativeRows = new Map();
        const reducedMotion=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const renderBranches = nodes => {
          const ul=document.createElement('ul'); ul.className='dhx_tree-list';
          for(const item of nodes) {
            const li=document.createElement('li'); li.className='dhx_tree-list-item' + (item.children.length ? ' dhx_tree-list-item--parent' : '');
            const wrapper=document.createElement('div'); wrapper.className=item.children.length?'dhx_tree-folder':'dhx_tree-list-item__content';
            const label=document.createElement('button'); label.type='button'; label.className='class-tree-node';
            label.dataset.classActivate=item.id;
            li.style.setProperty('--category-delay',Math.min(ul.childElementCount,10)*22+'ms');
            const text=document.createElement('span'); text.className='ontology-node-label'; text.textContent=item.name || item.label || item.id; label.append(text);
            label.onclick=()=>{if(saving)return;chosen.has(item.id)?chosen.delete(item.id):chosen.add(item.id);taxonomyTree.refreshAssignedStates();if(!reducedMotion())label.animate([{transform:'scale(1)'},{transform:'scale(1.045)'},{transform:'scale(1)'}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'});save.click();};
            wrapper.append(label);li.append(wrapper); nativeRows.set(item.id,label);
            if(item.children.length) {
              const children=renderBranches(item.children);
              const toggle=document.createElement('button'); toggle.type='button'; toggle.className='reel-class-toggle'; toggle.textContent='⌄'; toggle.setAttribute('aria-label','展开或收起'+(item.name || item.id)); toggle.setAttribute('aria-expanded','true');
              toggle.onclick=()=>{children.hidden=!children.hidden;toggle.setAttribute('aria-expanded',String(!children.hidden));toggle.textContent=children.hidden?'›':'⌄';if(!children.hidden&&!reducedMotion())children.animate([{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'ease-out'});};
              wrapper.prepend(toggle);li.append(children);
            }
            ul.append(li);
          }
          return ul;
        };
        taxonomyTree={
          refreshAssignedStates(){nativeRows.forEach((label,id)=>{label.classList.toggle('is-assigned',chosen.has(id));label.setAttribute('aria-pressed',String(chosen.has(id)));});},
          destroy(){nativeRows.clear();},
        };
        treeHost.classList.add('reel-class-tree-static');
        treeHost.append(renderBranches(roots));
        taxonomyTree.refreshAssignedStates();
        status.textContent = '共 ' + byId.size + ' 个分类';
        if(!rows.length)treeHost.textContent='暂无分类，请先在工作空间创建分类';
      } else {
        const data=await api('/api/kb/classes');if(!editor.open)return;
        const rows=Array.isArray(data)?data:data.items||[];
        list(current.tags).forEach(tag=>chosen.add(String(tag))); savedCategories=[...chosen];
        const ids=new Set(list(current.categoryIds || current.categories || current.class_ids).map(value=>String(value.id || value)));
        const byId=new Map(rows.map(row=>[String(row.id),row]));
        for(const id of [...ids]) { let parent=byId.get(id);const seen=new Set();while(parent&&!seen.has(parent.id)){seen.add(parent.id);ids.add(String(parent.id));parent=byId.get(String(parent.parent_id || parent.parent || ''));} }
        const treeHost=document.createElement('div');treeHost.className='reel-class-tree reel-class-tree-static reel-tag-choices';body.append(treeHost);
        const buttons=[];const available=new Set();
        const group=(name,tags)=>{
          if(!tags.length)return;
          const section=document.createElement('section');const heading=document.createElement('h4');heading.textContent=name;section.append(heading);
          const chips=document.createElement('div');chips.className='reel-tag-chip-list';
          tags.forEach(tag=>{tag=String(tag).trim();if(!tag)return;available.add(tag);const button=document.createElement('button');button.type='button';button.className='class-tree-node';button.textContent='# '+tag;
            button.onclick=()=>{if(saving)return;chosen.has(tag)?chosen.delete(tag):chosen.add(tag);taxonomyTree.refreshAssignedStates();save.click();};buttons.push({button,tag});chips.append(button);});section.append(chips);treeHost.append(section);
        };
        rows.filter(row=>ids.has(String(row.id))).forEach(row=>group(row.name || row.label || row.id,list(row.tags)));
        group('已有标签',[...chosen].filter(tag=>!available.has(tag)));
        taxonomyTree={refreshAssignedStates(){buttons.forEach(({button,tag})=>{button.classList.toggle('is-assigned',chosen.has(tag));button.setAttribute('aria-pressed',String(chosen.has(tag)));});},destroy(){buttons.length=0;}};
        taxonomyTree.refreshAssignedStates();
        if(!available.size)treeHost.textContent=ids.size?'所选分类暂无关联标签，请先在工作空间设置':'请先选择知识分类';

      }
      save.disabled=false;
      save.onclick=async()=>{
        saving=true;save.disabled=true;cancel.disabled=true;status.textContent='正在保存…';
        try {
          const values=kind==='category'?{categoryIds:[...chosen]}:{tags:[...chosen]};
          const result=await api('/api/kb/nodes/update',{}, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:targetId,...values})});
          if(result.ok===false)throw Error(result.error || '保存失败');
          if(idOf(node)===targetId)Object.assign(node,values);
          savedCategories=[...chosen];status.textContent='已保存';
        }catch(error){chosen.clear();savedCategories.forEach(id=>chosen.add(id));taxonomyTree?.refreshAssignedStates();status.textContent='保存失败：'+error.message;}finally{saving=false;save.disabled=false;cancel.disabled=false;}
      };
    }catch(error){status.textContent=error.message;body.textContent='';}
  }
  function stopMedia() { refs?.stage.querySelectorAll('video').forEach((video) => { video.pause(); video.removeAttribute('src'); video.load(); }); }
  function updateVideoControls() {
    const video = refs.stage.querySelector('video');
    const playing = !!video && !video.paused;
    const imageCandidate = refs.stage.querySelector('img');
    const image = imageCandidate?.dataset.videoBackdrop ? null : imageCandidate;
    const detailsHidden = playing || (!!image && !imageDetailsVisible);
    refs.main.classList.toggle('is-video-playing', playing);
    refs.main.classList.toggle('is-details-hidden', detailsHidden);
    refs.bottom.hidden = image ? detailsHidden : embedded ? false : detailsHidden;
    refs.caption.hidden = !isShorts() && refs.bottom.hidden;
    refs.stage.setAttribute('role', video || image ? 'button' : 'group');
    refs.stage.tabIndex = video || image ? 0 : -1;
    refs.stage.setAttribute('aria-label', video ? (playing ? '暂停视频并显示详情' : '播放视频') : image ? (imageDetailsVisible ? '隐藏图片详情' : '显示图片详情') : '知识媒体');
    refs.play.hidden = refs.mute.hidden = refs.seek.hidden = refs.time.hidden = !video || (playing && !isShorts());
    refs.playback.hidden = refs.seek.hidden && !(isShorts() && document.fullscreenElement === page.host);
    refs.centerPlay.hidden = !video || !video.paused;
    if (video) {
      refs.play.textContent = video.paused ? '▶' : 'Ⅱ';
      refs.play.setAttribute('aria-label', video.paused ? '播放' : '暂停');
      refs.muteLabel.textContent = video.muted ? '开启声音' : '关闭声音';
      refs.mute.setAttribute('aria-label', video.muted ? '开启声音' : '关闭声音');
      const time = (value) => { const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0; return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'); };
      refs.time.textContent = time(video.currentTime) + ' / ' + time(video.duration);
      refs.seek.disabled = !Number.isFinite(video.duration) || video.duration <= 0;
      refs.mute.setAttribute('aria-pressed', String(video.muted));
      refs.seek.value = Number.isFinite(video.duration) && video.duration > 0 ? video.currentTime / video.duration * 100 : 0;
      if (isShorts()) refs.seek.style.setProperty('--played', refs.seek.value + '%');
    }
  }
  async function playVideo(video, { deferBlocked = false, allowMutedFallback = true } = {}) {
    const token = version;
    try {
      await video.play();
      if (token === version && video.parentNode === refs.stage && dialog.open) {
        video.dataset.playBlocked = ''; updateVideoControls();
        if (isShorts() && video.muted && !muted && !refs.status.textContent) message('已静音播放，点击右下角扬声器开启声音', true);
        if (/点击.*播放|自动播放被浏览器|浏览器暂未允许/.test(refs.status.textContent)) message('');
      }
    } catch (error) {
      if (token !== version || video.parentNode !== refs.stage || !dialog.open || !video.paused) return;
      if (error.name === 'AbortError') return;
      updateVideoControls();
      if (error.name === 'NotAllowedError') {
        // Keep the feed moving when sound requires an explicit browser gesture.
        // Do not change the user's sound preference for subsequent videos.
        if (allowMutedFallback && !video.muted) {
          video.muted = true;
          return playVideo(video, { deferBlocked, allowMutedFallback: false });
        }
        video.dataset.playBlocked = 'true';
        if (!deferBlocked) message(isShorts() && !video.muted ? '点击播放并开启声音' : '浏览器暂未允许自动播放，请点击播放');
      } else if (error.name === 'NotSupportedError') message('此视频格式或编码不受浏览器支持');
      else message('视频播放失败，请检查网络后重试');
    }
  }
  function renderMedia() {
    if (toolsOpen()) setToolsOpen(false);
    imageDetailsVisible = false;
    stopMedia(); refs.stage.replaceChildren(); message('');
    const item = media[mediaIndex];
    const metadata = item?.kind === 'image'
      ? list(node.image_metadata).find(entry => entry && typeof entry === 'object' && entry.url === item.url)
      : null;
    refs.title.textContent = node.name || node.label || '知识';
    refs.detailLink.textContent = isShorts() && item ? refs.title.textContent : '查看完整信息';
    refs.detailLink.setAttribute('aria-label', '查看知识详情：' + refs.title.textContent);
    refs.description.textContent = node.description || node.desc_zh || '';
    if (!refs.imageCaption) {
      const caption = document.createElement('div');
      caption.className = 'home-reel-image-caption';
      const title = document.createElement('h3'), description = document.createElement('p');
      caption.append(title, description); refs.main.append(caption);
      refs.imageCaption = caption; refs.imageTitle = title; refs.imageDescription = description;
    }
    refs.imageTitle.textContent = metadata?.title || '';
    refs.imageDescription.textContent = metadata?.description || '';
    refs.imageTitle.hidden = !metadata?.title;
    refs.imageDescription.hidden = !metadata?.description;
    refs.imageCaption.hidden = item?.kind !== 'image' || !(metadata?.title || metadata?.description);
    refs.counter.textContent = media.length ? `${mediaIndex + 1} / ${media.length}` : '图文知识';
    refs.left.hidden = refs.right.hidden = media.length < 2;
    const showIndicators = !!page && page.mode !== 'relation' && media.length > 1;
    refs.mediaIndicators.hidden = !showIndicators;
    refs.mediaIndicators.replaceChildren();
    if (showIndicators) {
      media.forEach((_, index) => {
        const indicator = document.createElement('button');
        indicator.type = 'button';
        indicator.className = 'home-reel-media-indicator';
        indicator.setAttribute('aria-label', `第 ${index + 1} 个媒体`);
        indicator.setAttribute('aria-current', String(index === mediaIndex));
        indicator.classList.toggle('is-active', index === mediaIndex);
        indicator.onclick = () => moveMedia(index - mediaIndex);
        refs.mediaIndicators.append(indicator);
      });
      const active = refs.mediaIndicators.children[mediaIndex];
      refs.mediaIndicators.scrollLeft = active.offsetLeft + (active.offsetWidth - refs.mediaIndicators.clientWidth) / 2;
    }
    if (!item) {
      const empty = document.createElement('div'); empty.className = 'home-reel-empty';
      const title = document.createElement('strong'); title.textContent = node.name || node.label || '知识';
      const description = document.createElement('p'); description.textContent = node.description || node.desc_zh || '这条知识暂无图片或视频';
      empty.append(title, description); refs.stage.append(empty);
    } else {
      if (item.kind === 'video' && item.poster) {
        const backdrop = document.createElement('img');
        backdrop.src = item.poster;
        backdrop.alt = '';
        backdrop.draggable = false;
        backdrop.dataset.videoBackdrop = 'true';
        backdrop.setAttribute('aria-hidden', 'true');
        backdrop.className = 'home-reel-video-backdrop';
        refs.stage.append(backdrop);
      }
      const element = document.createElement(item.kind === 'video' ? 'video' : 'img');
      element.src = item.url;
      if (item.kind === 'video') {
        element.muted = muted; element.defaultMuted = muted; element.autoplay = true; element.playsInline = true; element.loop = true; element.preload = 'metadata';
        element.addEventListener('playing', () => { if (element.parentNode === refs.stage && /点击.*播放|自动播放被浏览器|浏览器暂未允许/.test(refs.status.textContent)) message(''); });
        ['play', 'pause', 'timeupdate', 'loadedmetadata', 'volumechange'].forEach((event) => element.addEventListener(event, updateVideoControls));
      } else { element.alt = metadata?.description || metadata?.title || node.name || node.label || '知识图片'; element.draggable = false; }
      element.addEventListener('error', () => { if (element.parentNode === refs.stage) message('媒体加载失败，可左右切换媒体或上下翻页'); });
      refs.stage.append(element);
      if (item.kind === 'video') void playVideo(element, { deferBlocked: !!departing });
    }
    updateVideoControls();
  }
  async function uploadMedia(files, kind) {
    if (!page || !node || busy || uploadBusy) return;
    if (!window.authUser) { message('请先登录后上传'); return; }
    const token = version, targetId = idOf(node);
    uploadBusy = true; refs.uploadVideo.disabled = true;
    try {
      for (const file of files) {
        const valid = kind === 'image' ? file.type.startsWith('image/') : /\.(mp4|webm|avi|mkv|ogg|mpeg)$/i.test(file.name);
        if (!valid || file.size > (kind === 'image' ? 20 : 5000) * 1024 * 1024) throw Error(kind === 'image' ? '请选择不超过 20MB 的图片' : '请选择支持格式且不超过 5000MB 的视频');
        message('正在上传并保存媒体…');
        const form = new FormData();
        form.append('file', file, file.name?.includes('.') ? file.name : `pasted-image.${file.type.split('/')[1] === 'jpeg' ? 'jpg' : file.type.split('/')[1] || 'png'}`);
        const uploaded = await api(`/api/kb/upload-${kind}`, {}, { method:'POST', body:form });
        if (token !== version || !dialog.open) return;
        if (!uploaded.url) throw Error('上传未返回媒体地址');
        const body = kind === 'image' ? { id:targetId, images:[uploaded.url], appendImages:true } : { id:targetId, videos:[uploaded.url], covers:[''], appendVideos:true, appendCovers:true };
        await api('/api/kb/nodes/update', {}, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
        if (token !== version || !dialog.open) return;
        const key = kind === 'image' ? 'images' : 'videos';
        node[key] = [...list(node[key]), uploaded.url];
        media = collectMedia(node); mediaIndex = media.findIndex(item => item.kind === kind && item.url === uploaded.url);
        renderMedia(); message('上传成功，已添加到当前知识', true);
      }
    } catch (error) { if (token === version && error.name !== 'AbortError') message(error.message); }
    finally { uploadBusy = false; refs.uploadVideo.disabled = false; refs.videoFile.value = ''; }
  }
  function moveMedia(direction) {
    if (busy || overlayMode || media.length < 2) return;
    mediaIndex = (mediaIndex + direction + media.length) % media.length;
    renderMedia();
  }
  function showCount(target, value, label) {
    const count = Math.max(0, Number(value) || 0);
    target.textContent = !isShorts() ? String(count) : !count ? label
      : count < 10000 ? String(count) : Number((count / 10000).toFixed(1)) + '万';
  }
  function counts(data) {
    liked = !!data.liked;
    refs.like.classList.toggle('is-active', liked);
    refs.like.setAttribute('aria-pressed', String(liked));
    showCount(refs.likeCount, data.likeCount, '点赞');
    showCount(refs.commentCount, data.commentCount, '评论');
    showCount(refs.shareCount, data.shareCount, '分享');
    if (data.favoriteCount != null) setFavoriteCount(data.favoriteCount);
  }
  function setFavoriteCount(value) {
    showCount(refs.favoriteCount, value, '收藏');
  }
  function setCreatorAvatar(data) {
    const avatar = String(data.creator_avatar || '').trim();
    const label = String(data.creator_username || data.name || data.label || '').trim();
    refs.creatorAvatar.replaceChildren();
    refs.creatorAvatar.hidden = isShorts() && !avatar && !data.creator_username;
    refs.creatorAvatar.setAttribute('aria-label', label ? `${label}的头像` : '知识上传者头像');
    if (/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(avatar)) {
      const image = document.createElement('img');
      image.src = avatar;
      image.alt = '';
      image.addEventListener('error', () => image.remove(), { once: true });
      refs.creatorAvatar.append(image);
    } else {
      refs.creatorAvatar.textContent = avatar || Array.from(label.replace(/^@/, ''))[0] || '知';
    }
  }
  async function loadInteractions(token) {
    try {
      const data = await api(`/api/knowledge/${encodeURIComponent(idOf(node))}/comments`);
      if (token !== version || !dialog.open) return;
      comments = data.comments || []; counts(data);
      if (overlayMode === 'comments') renderOverlay();
    } catch (error) { if (token === version && dialog.open) message(error.message); }
  }
  function renderNode(data) {
    refs.main.classList.toggle('is-loading-node', false);
    inlineClassification?.close();
    favorited=false;
    if(refs.favorite){refs.favorite.setAttribute('aria-pressed','false');refs.favoriteLabel.textContent='收藏';setFavoriteCount(0);}
    if(refs.viewCount){refs.viewCount.dataset.knowledgeViews=idOf(data);refs.viewCount.dataset.db=scope||'default';refs.viewCount.textContent=String(Number(data.viewCount)||0);}
    window.recordKnowledgeView?.(idOf(data),scope);
    if(window.authUser) {
      const token=version;
      api('/api/account/knowledge/favorites',{id:idOf(data)}).then(state=>{
        if(token!==version)return;favorited=Boolean(state.favorited);refs.favorite.setAttribute('aria-pressed',String(favorited));refs.favoriteLabel.textContent=favorited?'已收藏':'收藏';setFavoriteCount(state.favoriteCount);
      }).catch(()=>{});
    }
    node = data; media = collectMedia(node); mediaIndex = 0; overlayMode = ''; refs.overlay.hidden = true;
    refs.title.textContent = node.name || node.label || idOf(node);
    refs.description.textContent = node.description || node.desc_zh || '';
    refs.identity.textContent = category + (node.creator_username ? ' · @' + node.creator_username : '');
    setCreatorAvatar(node);
    comments = []; counts({}); refs.commentInput.value = '';
    renderMedia();
    if (!embedded) void loadInteractions(version);
    embedded?.onNodeChange?.(idOf(node));
    journey?.onNodeChange?.(idOf(node));
    portrait?.onNodeChange?.(node);
    page?.onNodeChange?.(idOf(node));
  }
  async function loadNode(id) {
    requestController?.abort(); requestController = new AbortController(); const token = ++version;
    busy = true; node = null; stopMedia(); refs.stage.replaceChildren(); message('正在加载知识…');
    refs.main.classList.toggle('is-loading-node', true);
    try {
      const data = await api('/api/kb/node', { id });
      if (token !== version || !dialog.open || currentScope() !== scope) return;
      if (!data.node) throw Error('知识不存在或不可访问');
      renderNode(data.node);
    } catch (error) { if (token === version && error.name !== 'AbortError') message(error.message + '，可重新打开卡片重试'); }
    finally { if (token === version) busy = false; }
  }
  function clearTransition() {
    animations.forEach((animation) => animation.cancel()); animations = [];
    departing?.querySelectorAll('video').forEach((video) => { video.pause(); video.removeAttribute('src'); video.load(); });
    departing?.remove(); departing = null;
  }
  async function slideNode(data, direction, token) {
    clearTransition();
    const animate = refs.main.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!animate) { renderNode(data); return; }
    const oldVideo = refs.stage.querySelector('video');
    oldVideo?.pause();
    departing = refs.main.cloneNode(true);
    if (isShorts()) departing.querySelector('[data-ref="tools"]')?.removeAttribute('id');
    departing.classList.add('home-reel-departing');
    departing.setAttribute('aria-hidden', 'true'); departing.inert = true;
    // Move the actual decoded media frame; cloning a video can flash or seek to a stale frame.
    departing.querySelector('[data-ref="stage"]').replaceChildren(...refs.stage.childNodes);
    refs.viewport.append(departing);
    renderNode(data);
    const options = { duration: 300, easing: 'cubic-bezier(.2,.65,.3,1)', fill: 'both' };
    animations = [
      departing.animate([{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(0,' + (-direction * 100) + '%,0)' }], options),
      refs.main.animate([{ transform: 'translate3d(0,' + (direction * 100) + '%,0)' }, { transform: 'translate3d(0,0,0)' }], options),
    ];
    await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    if (token === version) {
      clearTransition();
      const video = refs.stage.querySelector('video');
      if (video?.paused && video.dataset.playBlocked === 'true') void playVideo(video);
    }
  }
  async function randomPage(direction = 1) {
    if (busy || overlayMode || !node || !dialog.open) return;
    if (currentScope() !== scope) return close();
    if (journey || embedded) {
      const index = feed.findIndex(item => idOf(item) === idOf(node));
      if (embedded && (index < 0 || feed.length < 2)) return;
      const target = embedded
        ? feed[(index + direction + feed.length) % feed.length]
        : feed[index + direction];
      if (!target) {
        message(direction < 0 ? '已经到达起点站' : '已经到达终点站');
        if (direction > 0) journey?.onFinish?.();
        return;
      }
      return goTo(idOf(target), direction);
    }
    let target;
    if (direction < 0) {
      if (!history.length) { message('已经是本次浏览的第一条知识', isShorts()); return; }
      target = { id: history[history.length - 1] };
    } else {
      const others = feed.filter((item) => idOf(item) !== idOf(node));
      if (!others.length) { message('当前分类暂无其他知识', isShorts()); return; }
      const unseen = others.filter((item) => !recent.includes(idOf(item)));
      const candidates = unseen.length ? unseen : others;
      // Sample across the recommendation queue instead of always replaying its first item.
      if (page && window.kbViewMode === 'shorts') {
        const tier = item => { const entries = collectMedia(item); return entries.some(entry => entry.kind === 'video') ? 2 : entries.some(entry => entry.kind === 'image') ? 1 : 0; };
        const highestTier = Math.max(...candidates.map(tier));
        target = candidates.find(item => tier(item) === highestTier);
      } else {
        target = candidates[Math.floor(Math.random() * candidates.length)];
      }
    }
    busy = true; const token = ++version; message('');
    try {
      const data = await api('/api/kb/node', { id: idOf(target) });
      if (token !== version || !dialog.open) return;
      if (!data.node) throw Error('知识不存在或不可访问');
      if (direction < 0) history.pop(); else history.push(idOf(node));
      recent.push(idOf(node)); recent = recent.slice(-300);
      await slideNode(data.node, direction, token);
    } catch (error) { if (token === version && error.name !== 'AbortError') message(error.message); }
    finally { if (token === version) busy = false; }
  }
  async function goTo(id, direction = 1) {
    if ((!journey && !embedded) || busy || overlayMode || !dialog.open || !feed.some(item => idOf(item) === id)) return;
    if (currentScope() !== scope) return close();
    if (idOf(node) === id) return;
    busy = true; const token = ++version; message('正在加载知识…');
    try {
      const data = await api('/api/kb/node', { id });
      if (token !== version || !dialog.open) return;
      if (!data.node) throw Error('知识不存在或不可访问');
      await slideNode(data.node, direction, token);
    } catch (error) { if (token === version && error.name !== 'AbortError') message(error.message); }
    finally { if (token === version) busy = false; }
  }
  function renderOverlay() {
    refs.overlay.hidden = !overlayMode;
    refs.overlayTitle.textContent = overlayMode === 'comments' ? '评论' : '知识信息';
    refs.commentForm.hidden = overlayMode !== 'comments';
    const pages = overlayMode === 'comments'
      ? (comments.length ? comments.flatMap((item) => textPages(`${item.username || '用户'}：${item.content}`, 260)) : ['暂无评论，来说两句吧。'])
      : textPages([node.name, node.description || node.desc_zh, node.wiki_md].filter(Boolean).join('\n\n'), 260);
    overlayPage = Math.max(0, Math.min(overlayPage, pages.length - 1));
    refs.overlayText.textContent = pages[overlayPage];
    refs.overlayText.scrollTop = 0;
    refs.overlayCount.textContent = `${overlayPage + 1} / ${pages.length}`;
    refs.overlayPrev.disabled = overlayPage === 0; refs.overlayNext.disabled = overlayPage >= pages.length - 1;
  }
  async function action(kind) {
    if (busy || actionBusy || !node) return;
    if(kind==='favorite'){
      const token=version;actionBusy=true;
      try{const state=await api('/api/account/knowledge/favorites',{id:idOf(node)},{method:favorited?'DELETE':'POST'});if(token===version){favorited=Boolean(state.favorited);refs.favorite.setAttribute('aria-pressed',String(favorited));refs.favoriteLabel.textContent=favorited?'已收藏':'收藏';setFavoriteCount(state.favoriteCount);message(favorited?'已添加到个人收藏':'已取消收藏', true);}}
      catch(error){if(token===version)message(error.message);}finally{actionBusy=false;}
      return;
    }
    if (kind === 'info' && page && node && typeof window.setViewMode === 'function') {
      const id = idOf(node);
      window.setViewMode('knowledge_detail', { targetNodeId: id });
      return;
    }
    if (kind === 'comment' || kind === 'info') {
      if (isShorts() && inlineClassification?.open) inlineClassification.close();
      overlayMode = kind === 'comment' ? 'comments' : 'info';
      overlayPage = 0;
      renderOverlay();
      if (isShorts()) refs.overlayClose.focus({ preventScroll: true });
      return;
    }
    const token = version; actionBusy = true;
    try {
      const data = await api(`/api/knowledge/${encodeURIComponent(idOf(node))}/${kind}`, {}, { method: kind === 'like' && liked ? 'DELETE' : 'POST' });
      if (token !== version || !dialog.open) return;
      counts(data);
      if (kind === 'share') {
        const copied = await window.copyKnowledgeLink(data.shareUrl);
        if (token === version) message(copied ? '分享链接已复制' : '分享链接已生成', true);
      }
    } catch (error) { if (token === version) message(error.message); }
    finally { actionBusy = false; }
  }
  function close() {
    if (document.fullscreenElement && (document.fullscreenElement === dialog || document.fullscreenElement === page?.host)) {
      void document.exitFullscreen().catch(() => {});
    }
    if (dialog?.open) dialog.close();
    cleanup();
  }
  function cleanup() {
    clearTimeout(statusTimer);
    inlineClassification?.close();
    version++; requestController?.abort(); clearTransition(); stopMedia(); busy = false;
    if (oldOverflow !== undefined) { document.body.style.overflow = oldOverflow; oldOverflow = undefined; }
    if (focusBefore?.isConnected) focusBefore.focus({ preventScroll: true }); focusBefore = null;
    const endedJourney = journey; journey = null;
    dialog?.classList.toggle('is-knowledge-journey', false);
    endedJourney?.onClose?.();
    const endedPortrait = portrait; portrait = null;
    dialog?.classList.toggle('is-knowledge-portrait', false);
    endedPortrait?.onClose?.();
    const endedEmbedded = embedded; embedded = null;
    dialog?.classList.toggle('is-canvas-preview', false);
    if (endedEmbedded) document.body.append(dialog);
    endedEmbedded?.onClose?.();
    const endedPage = page; page = null;
    if (endedPage) {
      setToolsOpen(false);
      refs.rail.append(refs.creatorAvatar);
      refs.creatorAvatar.hidden = false;
    }
    if (refs?.rail && refs.rail.parentNode !== dialog) dialog.append(refs.rail);
    dialog?.classList.toggle('is-shorts-page', false);
    dialog?.classList.toggle('is-shorts-feed', false);
    if (endedPage) document.body.append(dialog);
  }
  // Fixed SVG geometry keeps the action icons independent of the installed icon font.
  const glyph = path => `<svg class="shorts-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  function create() {
    dialog = document.createElement('dialog'); dialog.id = 'homeMediaViewer'; dialog.setAttribute('aria-label', '知识媒体详情');
    dialog.innerHTML = `<div class="home-reel-viewport" data-ref="viewport"><div class="home-reel-main" data-ref="main">
      <div class="home-reel-stage" data-ref="stage"></div>
      <div class="home-reel-media-indicators" data-ref="mediaIndicators" role="group" aria-label="媒体轮播"></div>
      <div class="home-reel-top"><span class="home-reel-brand">知识发现</span><div><button data-ref="fullscreen" aria-label="全屏">⛶</button><button data-ref="close" aria-label="关闭知识详情">×</button></div></div>
      <button class="home-reel-media-nav is-left" data-ref="left" aria-label="上一个媒体">‹</button><button class="home-reel-media-nav is-right" data-ref="right" aria-label="下一个媒体">›</button>
      <div class="home-reel-caption" data-ref="caption"><span data-ref="identity"></span><h2 data-ref="title"></h2><p data-ref="description"></p><button data-action="info" data-ref="detailLink" class="home-reel-more">查看完整信息</button></div>
      <div class="home-reel-bottom" data-ref="bottom"><span data-ref="counter"></span><span><i class="fa-regular fa-eye" aria-hidden="true"></i> <b data-ref="viewCount" data-knowledge-views=""></b> 次浏览</span><span>← → 切媒体 · ↑ 历史 · ↓ 随机</span></div>
      <button class="home-reel-center-play" data-ref="centerPlay" aria-label="播放视频" hidden>▶</button>
      <div class="home-reel-playback" data-ref="playback" hidden><button data-ref="play" aria-label="播放">▶</button><button data-ref="mute" aria-label="关闭声音"><span data-ref="muteLabel">关闭声音</span>
        ${glyph('M11 4 5.5 9H2v6h3.5l5.5 5z M15 8a6 6 0 0 1 0 8 M18 5a10 10 0 0 1 0 14')}
        ${glyph('M11 4 5.5 9H2v6h3.5l5.5 5z M16 9l6 6 M22 9l-6 6')}
      </button><span data-ref="time" class="home-reel-time">0:00 / 0:00</span>
      <button data-ref="expandVideo" class="shorts-only" aria-label="全屏">${glyph('M3 9V4h6 M15 4h6v5 M21 15v5h-6 M9 20H3v-5')}${glyph('M9 4v5H3 M21 9h-6V4 M15 20v-5h6 M3 15h6v5')}</button></div>
      <input data-ref="seek" class="home-reel-seek" type="range" min="0" max="100" step="0.1" value="0" aria-label="视频进度">
      <section class="home-reel-overlay" data-ref="overlay" hidden><header><strong data-ref="overlayTitle"></strong><button data-ref="overlayClose" aria-label="关闭信息">×</button></header><p data-ref="overlayText"></p><div class="home-reel-pages"><button data-ref="overlayPrev">上一页</button><span data-ref="overlayCount"></span><button data-ref="overlayNext">下一页</button></div><form data-ref="commentForm"><textarea data-ref="commentInput" maxlength="2000" rows="2" placeholder="写下评论…" aria-label="评论内容"></textarea><button type="submit">发送评论</button></form></section>
      <aside class="home-reel-rail" aria-label="知识操作">
        <div data-ref="creatorAvatar" class="home-reel-creator-avatar"></div>
        <button data-action="like" data-ref="like" aria-label="点赞" aria-pressed="false">
          <i class="fa-regular fa-heart" aria-hidden="true"></i>
          ${glyph('M12 21S2 15 2 8.6C2 3 8.5 1 12 6c3.5-5 10-3 10 2.6C22 15 12 21 12 21Z')}
          <b data-ref="likeCount">0</b>
        </button>
        <button data-action="comment" data-ref="comment" aria-label="评论">
          <i class="fa-regular fa-comment" aria-hidden="true"></i>
          ${glyph('M21.5 11.5a9.3 8.8 0 0 1-9.5 9 11 11 0 0 1-4.5-1L2.8 21 4 16.5a8.4 8.4 0 0 1-1.5-5 9.5 9 0 0 1 19 0Z M8 11.5h.1 M12 11.5h.1 M16 11.5h.1')}
          <b data-ref="commentCount">0</b>
        </button>
        <button data-action="favorite" data-ref="favorite" aria-label="收藏知识" aria-pressed="false">
          <i class="fa-regular fa-bookmark" aria-hidden="true"></i>
          ${glyph('M5 5.5A2.5 2.5 0 0 1 7.5 3h9A2.5 2.5 0 0 1 19 5.5V21l-7-4.5L5 21Z')}
          <small data-ref="favoriteLabel">收藏</small><b data-ref="favoriteCount">0</b>
        </button>
        <button data-action="share" aria-label="分享">
          <i class="fa-solid fa-share" aria-hidden="true"></i>
          ${glyph('M13.5 3 22 11l-8.5 8v-5C8 14 5 15.4 2 20 2.5 12 6 8.5 13.5 8Z')}
          <b data-ref="shareCount">0</b>
        </button>
        <button data-ref="moreTools" class="shorts-only" aria-label="更多操作" aria-expanded="false" aria-controls="shortsTools">
          ${glyph('M5 12h.01 M12 12h.01 M19 12h.01')}<b>更多</b>
        </button>
        <div id="shortsTools" data-ref="tools" role="group" aria-label="更多操作">
          <button data-action="quick-category" aria-label="快速分类"><i class="fa-solid fa-folder-tree" aria-hidden="true"></i>${glyph('M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z M2 10h20')}<small>分类</small></button>
          <button data-action="quick-tags" aria-label="打标签"><i class="fa-solid fa-tags" aria-hidden="true"></i>${glyph('M3 3h9l9 9-9 9-9-9Z M8 8h.1')}<small>标签</small></button>
          <button data-ref="relationGraph" class="home-reel-graph" aria-label="查看知识关联关系图"><i class="fa-solid fa-diagram-project" aria-hidden="true"></i>${glyph('M12 8v4M5 16v-4h14v4 M9 3h6v5H9Z M2 16h6v5H2Z M16 16h6v5h-6Z')}<small>关系图</small></button>
          <button data-ref="uploadVideo" class="home-reel-upload" aria-label="上传视频"><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i>${glyph('M12 16V3 M6 9l6-6 6 6 M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4')}<small>上传视频</small></button>
          <input data-ref="videoFile" type="file" accept=".mp4,.webm,.avi,.mkv,.ogg,.mpeg" hidden>
        </div>
        <button data-ref="up" aria-label="返回上一条浏览历史"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i><small>上一条历史</small></button>
        <button data-ref="down" aria-label="向下随机翻页"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i><small>随机下一条</small></button>
      </aside>
    </div></div><div class="home-reel-status" data-ref="status" role="status" aria-live="polite"></div>`;
    refs = Object.fromEntries(Array.from(dialog.querySelectorAll('[data-ref]')).map((el) => [el.dataset.ref, el]));
    refs.rail = dialog.querySelector('.home-reel-rail');
    dialog.append(refs.rail);
    dialog.querySelectorAll('button').forEach((button) => { if (button.type !== 'submit' || !button.closest('form')) button.type = 'button'; });
    document.body.append(dialog);
    refs.close.onclick = () => page?.mode==='relation' && page.onCollapse ? page.onCollapse() : page?.mode==='relation' ? close() : page ? window.setViewMode?.('app_home') : close(); dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
    refs.left.onclick = () => moveMedia(-1); refs.right.onclick = () => moveMedia(1);
    refs.moreTools.onclick = event => {
      if (!isShorts() || busy || !node) return;
      if (inlineClassification?.open) inlineClassification.close();
      if (overlayMode) { overlayMode = ''; renderOverlay(); }
      setToolsOpen(!toolsOpen(), event?.detail === 0);
    };
    const dismissTools = event => {
      if (toolsOpen() && !event.target.closest?.('[data-ref="tools"],[data-ref="moreTools"]')) setToolsOpen(false);
    };
    window.addEventListener('pointerdown', dismissTools, true);
    window.addEventListener('focusin', dismissTools);
    refs.tools.addEventListener('click', event => {
      if (toolsOpen() && event.target.closest('button')) setToolsOpen(false, true);
    }, true);
    refs.relationGraph.onclick = () => { if(!page || busy || !node)return;window.openKnowledgeRelation?.(idOf(node)); };
    refs.uploadVideo.onclick = () => { if(page && !busy && !uploadBusy)refs.videoFile.click(); };
    refs.videoFile.onchange = () => uploadMedia(Array.from(refs.videoFile.files || []), 'video');
    window.addEventListener('paste', event => {
      if (!page || !dialog.open || window.kbViewMode !== 'shorts' || event.defaultPrevented || event.target?.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]')) return;
      const files = Array.from(event.clipboardData?.items || []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
      if (!files.length) return;
      event.preventDefault(); void uploadMedia(files, 'image');
    });
    refs.up.onclick = () => randomPage(-1); refs.down.onclick = () => randomPage(1);
    refs.play.onclick = refs.centerPlay.onclick = () => { message(''); const video = refs.stage.querySelector('video'); if (video) video.paused ? void playVideo(video) : video.pause(); };
    refs.stage.onclick = () => {
      if (Date.now() < suppressImageClickUntil) return;
      if (busy || overlayMode) return;
      const image = refs.stage.querySelector('img');
      if (image && !image.dataset.videoBackdrop) imageDetailsVisible = !imageDetailsVisible;
      else refs.play.onclick();
      updateVideoControls();
    };
    refs.stage.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); refs.stage.onclick(); }
    });
    refs.mute.onclick = () => {
      const video = refs.stage.querySelector('video');
      muted = video ? !video.muted : !muted;
      if (video) {
        video.muted = muted;
        if (!muted && refs.status.textContent.startsWith("已静音播放")) message("");
        if (!muted) void playVideo(video);
      }
      updateVideoControls();
    };
    refs.seek.oninput = () => { const video = refs.stage.querySelector('video'); if (video && Number.isFinite(video.duration)) video.currentTime = Number(refs.seek.value) / 100 * video.duration; };
    refs.fullscreen.onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await dialog.requestFullscreen(); } catch { message('当前浏览器不支持全屏'); } };
    // A dialog cannot enter fullscreen directly. Its host keeps the controls and media together.
    refs.expandVideo.onclick = async () => {
      try {
        if (document.fullscreenElement === page.host) await document.exitFullscreen();
        else await page.host.requestFullscreen();
      } catch { message('当前浏览器不支持全屏', true); }
    };
    document.addEventListener('fullscreenchange', () => {
      const full = !!page && document.fullscreenElement === page.host;
      refs.expandVideo.setAttribute('aria-label', full ? '退出全屏' : '全屏');
      if (isShorts()) updateVideoControls();
    });
    refs.overlayClose.onclick = () => {
      overlayMode = ''; renderOverlay();
      if (isShorts()) refs.comment.focus({ preventScroll: true });
    };
    refs.overlayPrev.onclick = () => { overlayPage--; renderOverlay(); }; refs.overlayNext.onclick = () => { overlayPage++; renderOverlay(); };
    refs.commentForm.onsubmit = async (event) => {
      event.preventDefault(); const content = refs.commentInput.value.trim(); if (!content || actionBusy) return;
      const token = version; actionBusy = true;
      try { await api(`/api/knowledge/${encodeURIComponent(idOf(node))}/comments`, {}, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) }); if (token === version) { refs.commentInput.value = ''; await loadInteractions(token); message('评论已发送', true); } }
      catch (error) { if (token === version) message(error.message); } finally { actionBusy = false; }
    };
    dialog.addEventListener('click', (event) => { const button = event.target.closest('[data-action]'); if (button?.dataset.action === 'quick-category') void quickTaxonomy('category'); else if (button?.dataset.action === 'quick-tags') void quickTaxonomy('tags'); else if (button) void action(button.dataset.action); });
    dialog.addEventListener('keydown', (event) => {
      if (toolsOpen()) {
        if (event.key === 'Escape') { event.preventDefault(); setToolsOpen(false, true); }
        return;
      }
      if (event.target.closest('[data-portrait-content]')) return;
      if (overlayMode) { if (event.key === 'Escape') { event.preventDefault(); refs.overlayClose.onclick(); } return; }
      if (event.target.closest('input,textarea,select') || event.altKey || event.ctrlKey || event.metaKey) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault(); if (event.repeat) return;
        if (event.key === 'ArrowLeft') moveMedia(-1); else if (event.key === 'ArrowRight') moveMedia(1); else void randomPage(event.key === 'ArrowUp' ? -1 : 1);
      }
    });
    dialog.addEventListener('wheel', (event) => {
      if (event.target.closest('[data-journey-sidebar],[data-portrait-content],[data-ref="tools"],.home-reel-overlay,.home-reel-image-caption p')) return;
      if (toolsOpen()) setToolsOpen(false);
      event.preventDefault(); if (overlayMode || busy || Date.now() - wheelAt < 800) return;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const delta = horizontal ? event.deltaX : event.deltaY;
      wheelSum += delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
      if (Math.abs(wheelSum) < 55) return;
      const direction = Math.sign(wheelSum); wheelSum = 0; wheelAt = Date.now();
      if (horizontal) moveMedia(direction); else void randomPage(direction);
    }, { passive: false });
    let imageSwipe = null, suppressImageClickUntil = 0;
    refs.stage.style.touchAction = 'pan-y';
    refs.stage.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || busy || overlayMode || media.length < 2 || media[mediaIndex]?.kind !== 'image') return;
      const image = refs.stage.querySelector('img:not([data-video-backdrop])');
      if (!image) return;
      imageSwipe = { id:event.pointerId, x:event.clientX, y:event.clientY, image, dx:0, locked:false, token:version };
    });
    refs.stage.addEventListener('pointermove', event => {
      const swipe = imageSwipe; if (!swipe || swipe.id !== event.pointerId) return;
      const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
      if (!swipe.locked) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
        if (Math.abs(dy) > Math.abs(dx)) { imageSwipe = null; return; }
        swipe.locked = true; touchStart = null;
        refs.stage.setPointerCapture(event.pointerId);
        swipe.image.style.willChange = 'transform';
        refs.stage.style.cursor = 'grabbing';
      }
      event.preventDefault(); swipe.dx = dx;
      swipe.image.style.transform = `translate3d(${dx}px,0,0)`;
    });
    const finishImageSwipe = async event => {
      const swipe = imageSwipe; if (!swipe || swipe.id !== event.pointerId) return;
      imageSwipe = null;
      if (!swipe.locked) return;
      event.stopPropagation(); touchStart = null; suppressImageClickUntil = Date.now() + 500;
      if (refs.stage.hasPointerCapture(event.pointerId)) refs.stage.releasePointerCapture(event.pointerId);
      refs.stage.style.cursor = '';
      const width = refs.stage.clientWidth;
      const commit = event.type !== 'pointercancel' && Math.abs(swipe.dx) > Math.min(90, width * .18);
      const direction = swipe.dx < 0 ? 1 : -1;
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const animation = swipe.image.animate([{transform:`translate3d(${swipe.dx}px,0,0)`},{transform:`translate3d(${commit ? -direction * width : 0}px,0,0)`}],{duration:reduced?0:220,easing:'cubic-bezier(.22,.61,.36,1)',fill:'forwards'});
      await animation.finished.catch(() => {});
      if (swipe.token !== version || !swipe.image.isConnected) { animation.cancel(); return; }
      swipe.image.style.transform = ''; swipe.image.style.willChange = ''; animation.cancel();
      if (commit) {
        moveMedia(direction);
        const next = refs.stage.querySelector('img:not([data-video-backdrop])');
        next?.animate([{transform:`translate3d(${direction * width}px,0,0)`},{transform:'translate3d(0,0,0)'}],{duration:reduced?0:260,easing:'cubic-bezier(.22,.61,.36,1)'});
      }
    };
    refs.stage.addEventListener('pointerup', finishImageSwipe);
    refs.stage.addEventListener('pointercancel', finishImageSwipe);
    dialog.addEventListener('pointerdown', (event) => { if (!event.target.closest('button,input,textarea,.home-reel-overlay,.reel-taxonomy-inline,[data-ref="tools"],[data-journey-sidebar],[data-portrait-content]')) touchStart = { x: event.clientX, y: event.clientY }; });
    dialog.addEventListener('pointerup', (event) => { if (!touchStart) return; const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y; touchStart = null; if (Math.max(Math.abs(dx), Math.abs(dy)) < 50) return; if (Math.abs(dx) > Math.abs(dy)) moveMedia(dx < 0 ? 1 : -1); else void randomPage(dy < 0 ? 1 : -1); });
    dialog.addEventListener('pointercancel', () => { touchStart = null; });
    // Canvas selection updates the node hash while the same embedded viewer stays open.
    window.addEventListener('hashchange', () => { if (page && window.kbViewMode === (page.mode==='relation'?'knowledge_graph':'shorts')) return; if (!embedded || window.kbViewMode !== 'vis') close(); });
    // 画布节点切换同时触发 popstate：内嵌详情保持打开，仅在路由离开关系画布时关闭
    window.addEventListener('popstate', () => {
      if (page && window.kbViewMode === (page.mode==='relation'?'knowledge_graph':'shorts')) return;
      if (!embedded || window.kbViewMode !== 'vis' || !/view=vis/.test(String(window.location.hash))) close();
    });
  }
  function open(id, options = {}) {
    if (dialog?.open) close();
    clearTransition();
    feed = Array.from(new Map((options.nodes || []).filter((item) => idOf(item)).map((item) => [idOf(item), item])).values());
    category = options.category || '当前分类';
    if (!dialog) create();
    embedded = options.embedded || null;
    page = options.page || null;
    dialog.classList.toggle('is-shorts-page', !!page);
    dialog.classList.toggle('is-shorts-feed', isShorts());
    if (isShorts()) {
      refs.main.append(refs.rail);
      refs.caption.append(refs.creatorAvatar);
      setToolsOpen(false);
    }
    if (page?.host) page.host.appendChild(dialog);
    dialog.classList.toggle('is-canvas-preview', !!embedded);
    if (embedded?.host) embedded.host.appendChild(dialog);
    journey = options.journey || null;
    portrait?.onClose?.();
    portrait = options.portrait || null;
    dialog.classList.toggle('is-knowledge-portrait', !!portrait);
    if (portrait?.element) dialog.append(portrait.element);
    dialog.classList.toggle('is-knowledge-journey', !!journey);
    if (journey?.sidebar) dialog.append(journey.sidebar);
    refs.up.setAttribute('aria-label', embedded ? '上一个画布节点' : journey ? '上一站' : '返回上一条浏览历史');
    refs.down.setAttribute('aria-label', embedded ? '下一个画布节点' : journey ? '下一站，终点继续滑动完成旅程' : page ? '下一条推荐知识' : '向下随机翻页');
    const upLabel = refs.up.querySelector('small'), downLabel = refs.down.querySelector('small');
    if (upLabel) upLabel.textContent = embedded ? '上一条' : journey ? '上一站' : '上一条历史';
    if (downLabel) downLabel.textContent = embedded ? '下一条' : journey ? '下一站' : page ? '下一条推荐' : '随机下一条';
    const hint = dialog.querySelector('.home-reel-bottom > span:last-child');
    if (hint) hint.textContent = embedded ? '左右切媒体 · 上下切节点' : journey ? '← → 切媒体 · ↑ ↓ 沿线路漫游' : page ? '滑动或点选切换媒体 · ↑ 历史 · ↓ 推荐' : '← → 切媒体 · ↑ 历史 · ↓ 随机';
    if (!dialog.open) {
      focusBefore = document.activeElement;
      if (embedded || page) dialog.show();
      else { oldOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; dialog.showModal(); }
    }
    muted = false;
    scope = currentScope(); recent = []; history = []; overlayMode = ''; refs.overlay.hidden = true; wheelAt = Date.now(); wheelSum = 0;
    void loadNode(id);
  }
  // Restore only an actively open standard detail panel after a browser reload.
  let reloadDetail = null;
  try {
    if (window.performance?.getEntriesByType('navigation')[0]?.type === 'reload') reloadDetail = JSON.parse(sessionStorage.getItem('kb-home-detail-reload') || 'null');
    sessionStorage.removeItem('kb-home-detail-reload');
  } catch {}
  window.addEventListener('pagehide', () => {
    try {
      if (dialog?.open && node && !journey && !portrait && !embedded && !page) sessionStorage.setItem('kb-home-detail-reload', JSON.stringify({ id: idOf(node), scope, category, nodes: feed.map((item) => ({id:idOf(item)})) }));
      else sessionStorage.removeItem('kb-home-detail-reload');
    } catch {}
  });
  window.addEventListener('load', () => {
    if (window.kbViewMode !== 'shorts' && reloadDetail && reloadDetail.scope === currentScope()) open(reloadDetail.id, {nodes:reloadDetail.nodes || [],category:reloadDetail.category});
    reloadDetail = null;
  }, {once:true});
  window.addEventListener('kb-auth-change',()=>{
    if(!dialog?.open||!node||!refs.favorite)return;
    favorited=false;refs.favorite.setAttribute('aria-pressed','false');refs.favoriteLabel.textContent='收藏';setFavoriteCount(0);
    if(window.authUser){const token=version;api('/api/account/knowledge/favorites',{id:idOf(node)}).then(state=>{if(token!==version)return;favorited=Boolean(state.favorited);refs.favorite.setAttribute('aria-pressed',String(favorited));refs.favoriteLabel.textContent=favorited?'已收藏':'收藏';setFavoriteCount(state.favoriteCount);}).catch(()=>{});}
  });
  window.homeKnowledgeMediaViewer = { open, close, goTo, collectMedia, textPages,
    isEmbedded: () => !!embedded,
    isPage: () => !!page,
    isRelation: () => page?.mode==='relation',
    updateFeed: (nodes) => { if (embedded || page) feed = nodes; },
  };
})();
