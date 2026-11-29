(() => {
  const start = document.createElement('button'); start.type = 'button'; start.className = 'btn'; start.textContent = '管理图片素材';
  document.querySelector('#galleryPanel .panel-header')?.append(start);
  const endpoint = path => { const u = new URL(path, location.origin); u.searchParams.set('db', window.getCurrentDbParam?.() || 'default'); return u; };
  const request = async (path, options) => { const r = await fetch(endpoint(path), options); if (!r.ok) throw new Error(await r.text()); return r.json(); };
  start.onclick = () => {
    const dialog = document.createElement('dialog'); dialog.style.cssText = 'width:min(1000px,90vw);max-height:85vh;border:1px solid #ddd;border-radius:12px;padding:20px';
    dialog.innerHTML = '<h3>图片素材</h3><div class="asset-toolbar"><button type="button" data-files>导入图片</button> <button type="button" data-folder>导入文件夹</button> <button type="button" data-associate>关联所选素材</button> <button type="button" data-more>加载更多</button> <button type="button" data-close>关闭</button></div><p>知识 ID（多个以逗号分隔） <input data-nodes aria-label="关联的知识 ID"></p><p data-status role="status"></p><div data-grid style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px"></div>';
    document.body.append(dialog); dialog.showModal();
    const selected = new Set(), status = dialog.querySelector('[data-status]'), grid = dialog.querySelector('[data-grid]'); let offset = 0;
    dialog.querySelector('[data-close]').onclick = () => dialog.close(); dialog.onclose = () => dialog.remove();
    const draw = asset => {
      const card = document.createElement('article'), check = document.createElement('input'); check.type = 'checkbox'; check.setAttribute('aria-label', `选择 ${asset.name}`); check.onchange = () => check.checked ? selected.add(asset._key) : selected.delete(asset._key);
      const img = document.createElement('img'); img.src = endpoint(asset.thumbnailUrl || asset.originalUrl); img.alt = asset.name; img.loading = 'lazy'; img.style.cssText = 'width:100%;height:130px;object-fit:contain'; img.onerror = () => { img.replaceWith(document.createTextNode('暂无预览，原图已保留')); };
      const title = document.createElement('p'); title.textContent = `${asset.name} · ${asset.width || '?'}×${asset.height || '?'} · ${asset.format} · ${Math.round(asset.size/1024)}KB`;
      const original = document.createElement('a'); original.href = endpoint(asset.originalUrl); original.target = '_blank'; original.rel = 'noopener'; original.textContent = '查看原图';
      const download = document.createElement('button'); download.textContent = '下载'; download.onclick = async () => { try { const r=await fetch(endpoint(asset.originalUrl)); if(!r.ok) throw new Error('下载失败'); const u=URL.createObjectURL(await r.blob()); const a=document.createElement('a'); a.href=u;a.download=asset.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000); } catch(e) {status.textContent=e.message;} };
      const edit = document.createElement('button'); edit.textContent = '编辑信息'; edit.onclick = async () => {
        const description = prompt('描述', asset.description || ''); if(description===null)return;
        const source = prompt('来源', asset.source || ''); if(source===null)return;
        const tags = prompt('标签，以逗号分隔', (asset.tags || []).join(',')); if(tags===null)return;
        try {Object.assign(asset,await request('/api/kb/image-assets',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:asset._key,description,source,tags:tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean)})})); status.textContent='信息已保存';}catch(e){status.textContent=e.message;}
      };
      card.append(check,img,title,original,download,edit);grid.append(card);
    };
    const load = async (reset=false) => { if(reset){offset=0;grid.replaceChildren();selected.clear();}const data=await request(`/api/kb/image-assets?offset=${offset}`); data.items.forEach(draw);offset+=data.items.length;status.textContent=`已加载 ${offset} 张素材`; };
    dialog.querySelector('[data-more]').onclick=()=>load().catch(e=>status.textContent=e.message);
    const importFiles = async files => { let failed=0,duplicates=0; const images=Array.from(files).filter(f=>/\.(jpe?g|png|gif|webp|svg|bmp|ico|avif|heic|heif)$/i.test(f.name)); for(let i=0;i<images.length;i++){const file=images[i]; status.textContent=`正在导入 ${i+1}/${images.length}`;try{const form=new FormData();form.append('file',file);form.append('source',file.webkitRelativePath||file.name); const data=await request('/api/kb/upload-image',{method:'POST',body:form});duplicates+=data.duplicate?1:0;}catch{failed++;}}await load(true);status.textContent=`导入结束：${images.length-failed} 成功，${duplicates} 重复，${failed} 失败`; };
    for(const [selector,folder] of [['[data-files]',false],['[data-folder]',true]])dialog.querySelector(selector).onclick=()=>{const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='image/*,.heic,.heif';if(folder)input.webkitdirectory=true;input.onchange=()=>importFiles(input.files).catch(e=>status.textContent=e.message);input.click();};
    dialog.querySelector('[data-associate]').onclick=async()=>{try{const nodeIds=dialog.querySelector('[data-nodes]').value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);const data=await request('/api/kb/image-assets/associate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assetIds:[...selected],nodeIds})});status.textContent=data.results.map(r=>`${r.id}: ${r.ok?'已关联':r.error}`).join('；');}catch(e){status.textContent=e.message;}};
    load().catch(e=>status.textContent=e.message);
  };
})();
