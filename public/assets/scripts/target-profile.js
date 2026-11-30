(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const db = params.get('db') || 'default';
  const fieldNames = {
    name:'名称',label:'名称',labels:'多语言名称',label_zh:'中文名称',label_en:'英文名称',
    description:'描述',descriptions:'多语言描述',summary:'摘要',aliases:'别名',aliases_by_language:'多语言别名',
    id:'标识',_id:'标识',_key:'编号',type:'类型',value:'内容',text:'文本',title:'标题',
    zh:'中文',en:'英文','zh-cn':'简体中文','zh-hans':'简体中文','zh-hant':'繁体中文',
    images:'图片',image:'图片',videos:'视频',video:'视频',cover:'封面',covers:'封面',
    created_at:'创建时间',updated_at:'更新时间',createdAt:'创建时间',updatedAt:'更新时间',
    creator:'创建者',created_by:'创建者',viewCount:'浏览次数',url:'链接',src:'地址',
    latitude:'纬度',longitude:'经度',amount:'数值',unit:'单位',time:'时间',precision:'精度',
    language:'语言',datavalue:'属性值',property:'属性',propertyId:'属性编号',propertyName:'属性名称',
    html:'正文',md:'正文',content:'内容',can_edit:'允许编辑',ontology:'本体',classes:'分类',
  };
  function stringify(value, depth = 0) {
    if (value == null) return '—';
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try { return stringify(JSON.parse(trimmed), depth); } catch {}
      }
      return value || '—';
    }
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (typeof value !== 'object') return String(value);
    if (depth > 10) return '更多嵌套内容';
    if (Array.isArray(value)) return value.length ? value.map(item => stringify(item, depth + 1)).join('\n') : '—';
    // Stored language and typed-value wrappers carry a single readable value.
    if ('value' in value && Object.keys(value).every(key => ['value','language','type','datatype'].includes(key))) return stringify(value.value, depth + 1);
    const entries = Object.entries(value).filter(([,item]) => item != null && item !== '');
    return entries.length ? entries.map(([key,item]) => `${fieldNames[key] || key}：${stringify(item, depth + 1)}`).join('\n') : '—';
  }
  const label = value => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(label).filter(Boolean).join('、');
    return value ? label(value.zh || value['zh-cn'] || value.en || value.value || Object.values(value)[0]) : '';
  };
  const element = (tag, text, className) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; };
  const empty = host => host.append(element('p', '暂无记录', 'empty'));
  const row = (host, key, value) => { const item = element('div', null, 'row'); item.append(element('b', key), element('span', stringify(value))); host.append(item); };
  const profileUrl = target => { const url = new URL('/target-profile', location.origin); url.searchParams.set('db', db); url.searchParams.set('id', target); return url.href; };
  const svgElement = (tag, attrs = {}, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key,value]) => node.setAttribute(key, value));
    if (text != null) node.textContent = text;
    return node;
  };
  function renderNetwork(name, records) {
    const host = $('network'); host.replaceChildren();
    const svg = svgElement('svg', {viewBox:'0 0 640 430', role:'img', 'aria-label':`${name}的直接关联网络`});
    for (const radius of [90,165]) svg.append(svgElement('ellipse',{cx:320,cy:205,rx:radius*1.45,ry:radius, class:'orbit'}));
    const visible = records.slice(0,16);
    visible.forEach((record,index) => {
      const angle = index / visible.length * Math.PI * 2 - Math.PI / 2;
      const x = 320 + Math.cos(angle)*245, y = 205 + Math.sin(angle)*158;
      svg.append(svgElement('line',{x1:320,y1:205,x2:x,y2:y,class:'graph-edge'}));
      const link = svgElement(record.id ? 'a' : 'g', record.id ? {href:profileUrl(record.id),class:'graph-target'} : {class:'graph-target'});
      link.append(svgElement('title',{},`${record.title} · ${record.relation}`));
      link.append(svgElement('circle',{cx:x,cy:y,r:record.count > 1 ? 17 : 12,class:'graph-dot'}));
      link.append(svgElement('text',{x,y:y+33,'text-anchor':'middle',class:'graph-label'},record.title.length>12 ? record.title.slice(0,11)+'…' : record.title));
      svg.append(link);
    });
    const center = svgElement('g');
    center.append(svgElement('circle',{cx:320,cy:205,r:54,class:'graph-halo'}),svgElement('circle',{cx:320,cy:205,r:40,class:'graph-center'}));
    center.append(svgElement('text',{x:320,y:201,'text-anchor':'middle',class:'graph-center-label'},name.length>9?name.slice(0,8)+'…':name),svgElement('text',{x:320,y:223,'text-anchor':'middle',class:'graph-sub'},`${records.length} 个关联目标`));
    svg.append(center); host.append(svg);
    $('graphLimit').textContent = records.length > 16 ? `图示前 16 个，全部见关联明细` : '';
  }
  async function api(path) {
    const url = new URL(path, location.origin); url.searchParams.set('db', db);
    if (url.pathname === '/api/wiki/page') {
      url.searchParams.set('entityId', id.startsWith('entity/') ? id : 'entity/' + id);
      url.searchParams.set('create_if_missing', '0');
    } else url.searchParams.set('id', id);
    const response = await fetch(url, {credentials:'same-origin'});
    if (!response.ok) throw new Error(`请求失败 (${response.status})`);
    return response.json();
  }
  let attributes = [];
  function renderAttributes() {
    $('attributes').replaceChildren(); const query = $('search').value.toLowerCase();
    attributes.filter(item => stringify(item).toLowerCase().includes(query)).forEach(item => row($('attributes'), label(item.property_label_zh || item.property_label || item.property || item.name || item.key) || '属性', item.value ?? item.val ?? item.text ?? item));
    if (!$('attributes').children.length) empty($('attributes'));
  }
  async function load() {
    if (!id) { $('status').textContent = '缺少目标 ID，请从知识详情页进入。'; return; }
    $('refresh').disabled = true; $('status').textContent = '正在同步目标档案…';
    try {
      const results = await Promise.allSettled([api('/api/kb/node'), api('/api/kb/node/attributes'), api('/api/kb/node/relation-insights'), api('/api/wiki/page')]);
      if (results[0].status !== 'fulfilled') throw results[0].reason;
      const data = results[0].value; const doc = data.node || data.doc;
      if (!doc) throw new Error('未找到目标或无访问权限');
      const insights = results[2].status === 'fulfilled' ? results[2].value : {};
      const neighbors = insights.neighbors || data.neighbors || [];
      const direct = insights.relationInsights?.direct;
      const relationItems = Array.isArray(direct) ? direct : neighbors;
      attributes = results[1].status === 'fulfilled' ? results[1].value.items || [] : [];
      const attributeName = item => label(item.property_label_zh || item.property_label || item.property || item.name || item.key) || '属性';
      const priority = item => {
        const name = attributeName(item);
        if (/类型|职业|身份|国籍|国家|总部|地点|出生|成立|组织|隶属|职务|状态|位置|坐标|instance of|occupation|country|headquarters|position|date of birth/i.test(name)) return 2;
        if (/编号|标识符|外部|网址|链接|ID$|identifier|url|website/i.test(name)) return 0;
        return 1;
      };
      $('coreFacts').replaceChildren();
      const facts = attributes.map((item,index) => ({item,index})).sort((a,b) => priority(b.item) - priority(a.item) || a.index-b.index).slice(0,12);
      $('factComposition').replaceChildren();
      for (const [title,rank] of [['关键要素',2],['其他属性',1],['标识链接',0]]) {
        const count = attributes.filter(item => priority(item) === rank).length;
        const bar = element('div',null,'composition-item'); bar.append(element('span',title));
        const track = element('div',null,'composition-track'); const fill = element('i'); fill.style.width = `${attributes.length ? count/attributes.length*100 : 0}%`; track.append(fill);
        bar.append(track,element('strong',count)); $('factComposition').append(bar);
      }
      facts.forEach(({item}) => row($('coreFacts'), attributeName(item), item.value ?? item.val ?? item.text ?? item));
      if (!facts.length) empty($('coreFacts'));
      ['images','identity','metrics','network','relations','metadata'].forEach(key => $(key).replaceChildren());
      const name = label(doc.label_zh || doc.name || doc.label || doc.labels) || id;
      $('name').textContent = name; document.title = name + ' · 目标画像';
      $('headerTarget').textContent = name;
      $('description').textContent = label(doc.description || doc.descriptions || doc.summary) || '暂无描述';
      const mediaList = value => {
        if (typeof value === 'string') { try { return mediaList(JSON.parse(value)); } catch { return value.trim() ? [value.trim()] : []; } }
        return Array.isArray(value) ? value.flatMap(mediaList) : [];
      };
      const localMedia = value => {
        try { const url = new URL(value, location.origin); return url.origin === location.origin && url.pathname.startsWith('/static/uploads/') ? url.href : ''; } catch { return ''; }
      };
      const videos = [...new Set([...mediaList(doc.video), ...mediaList(doc.videos)].map(localMedia).filter(Boolean))];
      const covers = mediaList(doc.covers || doc.cover);
      const player = $('videoPlayer');
      $('videoDialog').close();
      player.pause(); player.removeAttribute('src'); player.removeAttribute('poster'); player.load();
      $('videoList').replaceChildren(); $('videoError').replaceChildren();
      $('videoSection').hidden = !videos.length;
      $('videoCount').textContent = `(${videos.length})`;
      const selectVideo = index => {
        player.pause(); $('videoError').replaceChildren();
        player.src = videos[index];
        const poster = localMedia(covers[index] || '');
        if (poster) player.poster = poster; else player.removeAttribute('poster');
        $('videoList').querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
        player.load();
        $('videoTitle').textContent = `${name} · 视频 ${index + 1}`;
        $('videoDialog').showModal();
      };
      videos.forEach((url, index) => {
        const button = element('button', null, 'video-record'); button.type = 'button';
        const poster = localMedia(covers[index] || '');
        if (poster) { const image = element('img'); image.src = poster; image.alt = ''; image.loading = 'lazy'; button.append(image); }
        else button.append(element('span', '▶', 'video-symbol'));
        const info = element('span', null, 'video-record-info');
        let filename = ''; try { filename = decodeURIComponent(new URL(url).pathname.split('/').pop()); } catch {}
        info.append(element('strong', `视频 ${index + 1}`), element('small', filename || '本地视频文件'));
        button.append(info, element('span', '播放', 'video-play')); button.onclick = () => selectVideo(index); $('videoList').append(button);
      });
      player.onerror = () => {
        $('videoError').textContent = '视频无法播放，';
        const link = element('a', '打开原文件'); link.href = player.src; link.target = '_blank'; link.rel = 'noopener noreferrer'; $('videoError').append(link);
      };
      row($('identity'), '目标标识', doc._id || doc.id || id); row($('identity'), '所属知识库', db); row($('identity'), '别名', label(doc.aliases_by_language || doc.aliases) || '暂无记录');
      const imageValues = doc.images || doc.image || [];
      let images = imageValues; if (typeof images === 'string') { try { images = JSON.parse(images); } catch { images = [images]; } }
      for (const value of Array.isArray(images) ? images : [images]) {
        try { const url = new URL(typeof value === 'string' ? value : value.url || value.src, location.origin); if (url.origin !== location.origin || !url.pathname.startsWith('/static/uploads/')) continue; const img = element('img'); img.src = url.href; img.alt = name; img.loading = 'lazy'; $('images').append(img); } catch {}
      }
      for (const [title, count] of [['属性记录', attributes.length], ['关联记录', neighbors.length], ['档案字段', Object.keys(doc).length]]) { const card = element('div', title, 'metric'); card.append(element('strong', count)); $('metrics').append(card); }
      $('mediaCount').textContent = `${videos.length} 视频`;
      $('mediaEmpty').hidden = Boolean(videos.length);
      const graphRecords = [];
      const summary = insights.relationInsights?.summary;
      $('relationSummary').textContent = summary ? `直接目标 ${summary.entities ?? relationItems.length} · 关系 ${summary.relations ?? '—'} · 入向 ${summary.incoming ?? '—'} · 出向 ${summary.outgoing ?? '—'}` : `直接关联目标 ${relationItems.length}`;
      for (const item of relationItems) {
        const target = item.node || item; const edge = item.edge || {}; const targetId = target._id || target.id || target._key;
        const title = label(target.label_zh || target.name || target.label || target.labels) || targetId || '关联目标';
        const normalizeId = value => String(value || '').replace(/^entity\//, '');
        const describeRelation = record => {
          const direction = record.direction || (record.source && normalizeId(record.source) === normalizeId(id) ? 'outgoing' : record.target && normalizeId(record.target) === normalizeId(id) ? 'incoming' : '');
          const predicate = label(record.propertyName || record.property_label_zh || record.property_label || record.label || record.property || record.propertyId) || '关联关系';
          return `${direction === 'incoming' ? '入向 · ' : direction === 'outgoing' ? '出向 · ' : ''}${predicate}`;
        };
        const relation = Array.isArray(item.relations) && item.relations.length ? item.relations.map(describeRelation).join(' / ') : describeRelation(edge);
        graphRecords.push({id:targetId,title,relation,count:item.relations?.length || 1});
        const detail = element('div', null, 'row'); const link = element(targetId ? 'a' : 'span', title); if (targetId) link.href = profileUrl(targetId); detail.append(link, element('p', relation)); $('relations').append(detail);
      }
      if (!neighbors.length) empty($('relations'));
      renderNetwork(name,graphRecords);
      const page = results[3].status === 'fulfilled' ? results[3].value.page || {} : {};
      const source = page.html || data.page?.html || doc.html;
      if (source) {
        const parsed = new DOMParser().parseFromString(stringify(source), 'text/html');
        parsed.querySelectorAll('script,style,iframe,object').forEach(node => node.remove());
        // Preserve paragraph boundaries without injecting stored HTML.
        parsed.querySelectorAll('p,div,section,article,h1,h2,h3,h4,li,tr,blockquote,br').forEach(node => node.append(document.createTextNode('\n')));
        $('article').textContent = parsed.body.textContent.trim() || page.md || '暂无正文';
      } else $('article').textContent = page.md || data.page?.md || doc.content || doc.text || (results[3].status === 'rejected' ? '正文加载失败，请刷新重试。' : '暂无正文');
      Object.entries(doc).forEach(([key,value]) => {
        if (['html','md','content'].includes(key)) return;
        row($('metadata'), fieldNames[key] || key, value);
      });
      $('coverage').replaceChildren();
      for (const [title, present] of [['属性',attributes.length],['关系',relationItems.length],['图片',$('images').children.length],['视频',videos.length],['正文',source || page.md || doc.content || doc.text]]) {
        const tag = element('span', `${title} ${present ? '已收录' : '未收录'}`, present ? 'coverage-tag present' : 'coverage-tag'); $('coverage').append(tag);
      }
      $('attributeCount').textContent = `(${attributes.length})`; renderAttributes();
      const failures = results.slice(1).filter(result => result.status === 'rejected').length;
      $('status').textContent = failures ? '部分数据加载失败，可刷新重试' : '';
      $('refresh').title = `更新于 ${new Date().toLocaleString('zh-CN')}`;
    } catch (error) { $('status').textContent = '加载失败：' + error.message; }
    finally { $('refresh').disabled = false; }
  }
  $('search').addEventListener('input', renderAttributes);
  $('openArticle').onclick = () => $('articleDialog').showModal();
  $('openMetadata').onclick = () => $('metadataDialog').showModal();
  document.querySelectorAll('[data-close-dialog]').forEach(button => button.onclick = () => button.closest('dialog').close());
  $('closeVideo').onclick = () => $('videoDialog').close();
  $('videoDialog').addEventListener('close', () => $('videoPlayer').pause());
  $('refresh').onclick = load;
  $('fullscreen').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { $('status').textContent = '浏览器未允许全屏，请使用浏览器全屏功能。'; } };
  load();
})();
