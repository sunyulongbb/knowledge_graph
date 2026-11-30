(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const db = params.get('db') || 'default';
  const stringify = value => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2);
  const label = value => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(label).filter(Boolean).join('、');
    return value ? label(value.zh || value['zh-cn'] || value.en || value.value || Object.values(value)[0]) : '';
  };
  const element = (tag, text, className) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; };
  const empty = host => host.append(element('p', '暂无记录', 'empty'));
  const row = (host, key, value) => { const item = element('div', null, 'row'); item.append(element('b', key), element('span', stringify(value))); host.append(item); };
  const profileUrl = target => { const url = new URL('/target-profile', location.origin); url.searchParams.set('db', db); url.searchParams.set('id', target); return url.href; };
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
      $('network').append(element('div', name, 'node core'));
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
        const card = element(targetId ? 'a' : 'div', title, 'node'); if (targetId) card.href = profileUrl(targetId); card.append(element('small', relation)); $('network').append(card);
        const detail = element('div', null, 'row'); const link = element(targetId ? 'a' : 'span', title); if (targetId) link.href = profileUrl(targetId); detail.append(link, element('p', relation)); $('relations').append(detail);
      }
      if (!neighbors.length) empty($('relations'));
      const page = results[3].status === 'fulfilled' ? results[3].value.page || {} : {};
      const source = page.html || data.page?.html || doc.html;
      if (source) {
        const parsed = new DOMParser().parseFromString(stringify(source), 'text/html');
        parsed.querySelectorAll('script,style,iframe,object').forEach(node => node.remove());
        // Preserve paragraph boundaries without injecting stored HTML.
        parsed.querySelectorAll('p,div,section,article,h1,h2,h3,h4,li,tr,blockquote,br').forEach(node => node.append(document.createTextNode('\n')));
        $('article').textContent = parsed.body.textContent.trim() || page.md || '暂无正文';
      } else $('article').textContent = page.md || data.page?.md || doc.content || doc.text || (results[3].status === 'rejected' ? '正文加载失败，请刷新重试。' : '暂无正文');
      Object.entries(doc).forEach(([key,value]) => row($('metadata'), key, value));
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
  $('closeVideo').onclick = () => $('videoDialog').close();
  $('videoDialog').addEventListener('close', () => $('videoPlayer').pause());
  $('refresh').onclick = load;
  $('fullscreen').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { $('status').textContent = '浏览器未允许全屏，请使用浏览器全屏功能。'; } };
  load();
})();
