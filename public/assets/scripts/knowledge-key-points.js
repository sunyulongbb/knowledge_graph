(function(){
  let current=null,editing=false;
  const box=document.createElement('details');box.className='knowledge-key-points';box.open=true;
  const summary=document.createElement('summary');summary.textContent='Key Points';
  const body=document.createElement('div');body.className='key-points-body';box.append(summary,body);
  const points=()=>{let value=current?.key_points;if(!value){let data=current?.data;try{if(typeof data==='string')data=JSON.parse(data);}catch{}value=data?.key_points;}return value||{};};
  function render(){
    if(!current||editing)return;
    body.replaceChildren();
    const mode=window.kbDetailLanguage?.getMode()||'zh';
    const languages=mode==='bilingual'?['en','zh']:[mode];
    const saved=points();let count=0;
    languages.forEach(lang=>{const items=Array.isArray(saved[lang])?saved[lang]:[];if(!items.length)return;const list=document.createElement('ul');list.lang=lang;items.forEach(text=>{const li=document.createElement('li');li.textContent=text;list.append(li);count++;});body.append(list);});
    box.hidden=!count&&!current.can_edit;
    if(current.can_edit){const button=document.createElement('button');button.type='button';button.className='btn key-points-edit';button.textContent=count?'编辑要点':'添加要点';button.onclick=edit;body.append(button);}
  }
  function edit(){
    if(editing||!current?.can_edit)return;editing=true;box.open=true;body.replaceChildren();
    const snapshot=current,db=window.getCurrentDbParam()||'default',map=points();
    const mode=window.kbDetailLanguage?.getMode()||'zh',languages=mode==='bilingual'?['en','zh']:[mode];const inputs={};
    languages.forEach(lang=>{
      const section=document.createElement('div');section.className='key-points-editor';section.lang=lang;
      const list=document.createElement('div');section.append(list);inputs[lang]=list;
      const add=document.createElement('button');add.type='button';add.className='btn key-points-add';add.textContent=lang==='en'?'+ Add point':'+ 添加要点';
      const addRow=(value='',focus=false)=>{
        if(list.children.length>=30)return;
        const row=document.createElement('div');row.className='key-point-edit-row';
        const input=document.createElement('textarea');input.rows=2;input.maxLength=2000;input.lang=lang;input.value=value;input.placeholder=lang==='en'?'Enter a key point':'填写一条要点';input.setAttribute('aria-label',input.placeholder);
        const remove=document.createElement('button');remove.type='button';remove.className='btn';remove.textContent='×';remove.setAttribute('aria-label',lang==='en'?'Remove point':'删除此要点');
        remove.onclick=()=>{row.remove();add.disabled=false;};row.append(input,remove);list.append(row);add.disabled=list.children.length>=30;if(focus)input.focus();
      };
      const values=Array.isArray(map[lang])&&map[lang].length?map[lang]:[''];values.forEach(value=>addRow(value));
      add.onclick=()=>addRow('',true);section.append(add);body.append(section);
    });
    const save=document.createElement('button'),cancel=document.createElement('button'),status=document.createElement('span');status.setAttribute('role','status');save.type=cancel.type='button';save.className=cancel.className='btn';save.textContent='保存';cancel.textContent='取消';body.append(save,cancel,status);
    cancel.onclick=()=>{editing=false;render();};
    save.onclick=async()=>{
      const patch=Object.fromEntries(Object.entries(inputs).map(([lang,list])=>[lang,Array.from(list.querySelectorAll('textarea')).map(input=>input.value.trim()).filter(Boolean)]));
      if(Object.values(patch).some(items=>items.length>30||items.some(text=>text.length>2000))){status.textContent='每种语言最多 30 条，每条最多 2000 字';return;}
      body.querySelectorAll('button,textarea').forEach(control=>control.disabled=true);status.textContent='正在保存…';
      try{const url=new URL('/api/kb/nodes/update',location.origin);url.searchParams.set('db',db);const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:snapshot.id||snapshot._id,key_points:patch})});const result=await response.json().catch(()=>({}));if(!response.ok||result.ok===false)throw new Error(result.error||'保存失败');snapshot.key_points={...map,...patch};editing=false;render();}catch(error){status.textContent=error.message;}finally{body.querySelectorAll("button,textarea").forEach(control=>control.disabled=false);}
    };
    inputs[languages[0]].querySelector('textarea')?.focus();
  }
  window.kbKeyPoints={show(doc){current=doc;editing=false;const view=document.getElementById('wikiView');if(view)view.before(box);render();}};
  document.addEventListener('click',event=>{if(event.target.closest('[data-knowledge-body-mode]'))setTimeout(render,0);});
})();
