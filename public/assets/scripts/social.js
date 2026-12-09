(() => {
  const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dialog=document.createElement('dialog');dialog.className='social-dialog';document.body.append(dialog);
  let mode='users', sharing=null, version=0;
  async function api(path,body,method){const response=await fetch('/api/social/'+path,{method:method||(body?'POST':'GET'),headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const data=await response.json();if(!response.ok)throw Error(data.error);return data;}
  function avatar(user){const raw=String(user.avatar||'').trim();return /^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(raw)?`<img src="${esc(raw)}" alt="">`:esc(raw&&Array.from(raw).length<=8?raw:Array.from(user.displayName||user.username||'?')[0]);}
  function shell(title){dialog.innerHTML=`<header class="social-heading"><h2>${title}</h2><button type="button" data-social-close aria-label="关闭">×</button></header><div class="social-tabs"><button data-social-tab="users">发现用户</button><button data-social-tab="friends">互关好友</button><button data-social-tab="messages">好友消息</button></div><div class="social-status" role="status"></div><div class="social-content"></div>`;}
  async function render(){const token=++version;const host=dialog.querySelector('.social-content'),status=dialog.querySelector('.social-status');status.textContent='加载中…';
    try{const data=await api(mode);if(token!==version)return;status.textContent='';
      if(mode==='messages'){host.innerHTML=data.items.map(m=>`<article class="social-message ${m.read_at?'':'is-unread'}"><div class="social-person"><span class="social-avatar">${avatar(m)}</span><strong>${esc(m.displayName||m.username)}</strong><small>${esc(m.created_at)}</small></div><p>分享了一条知识</p><a data-message="${m.id}" href="/${encodeURIComponent(m.project_slug)}/home#view=knowledge_detail&node=${encodeURIComponent(m.node_id)}" target="_blank" rel="noopener">${esc(m.title)} ↗</a></article>`).join('')||'<p>暂无好友消息</p>';return;}
      host.innerHTML=(mode==='users'?'<p class="social-hint">互相关注后即可分享知识、接收好友消息。</p>':'')+data.items.map(u=>`<div class="social-person"><button type="button" class="social-avatar" data-user-profile="${u.id}" aria-label="${esc(u.displayName||u.username)}">${avatar(u)}</button><div><strong>${esc(u.displayName||u.username)}</strong><small>@${esc(u.username)}${u.mutual?' · 互相关注':u.followsYou?' · 关注了你':''}</small></div>${sharing?`<button data-social-send="${u.id}">发送</button>`:`<button data-social-follow="${u.id}" data-following="${mode==='friends'||!!u.following}">${mode==='friends'||u.following?'取消关注':'关注'}</button>`}</div>`).join('')||(sharing?'<p>暂无互关好友，请先与好友互相关注。</p>':'<p>暂无用户</p>');
    }catch(error){if(token===version)status.textContent=error.message;}}
  function open(next='users',node=null){if(!window.authUser){document.getElementById('homeDiscoveryLogin')?.click();return;}mode=next;sharing=node;shell(node?'分享知识给好友':'好友与消息');if(node)dialog.querySelector('.social-tabs').hidden=true;if(!dialog.open)dialog.showModal();render();}
  window.openFriendShare=node=>open('friends',node);
  window.openUserProfile=id=>{
    const url=new URL(location.href);url.searchParams.delete('profileTab');url.searchParams.delete('profilePage');
    if(Number(id)===Number(window.authUser?.id))url.searchParams.delete('profileUser');else url.searchParams.set('profileUser',String(id));
    history.pushState(history.state,'',url);dialog.close();
    if(window.kbViewMode==='profile')window.loadUserProfile?.();else window.setViewMode('profile');
  };
  document.addEventListener('click',event=>{
    const person=event.target.closest('[data-user-profile]');
    if(person&&Number(person.dataset.userProfile)>0){event.preventDefault();event.stopImmediatePropagation();window.openUserProfile(person.dataset.userProfile);return;}
    if(event.target.closest('[data-home-action="account"]')){
      const url=new URL(location.href);url.searchParams.delete('profileUser');history.replaceState(history.state,'',url);
    }
  },true);
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-follow-user]');if(!button)return;
    if(!window.authUser){document.getElementById('homeDiscoveryLogin')?.click();return;}
    button.disabled=true;
    try{const data=await api('follow/'+button.dataset.followUser,null,button.dataset.following==='true'?'DELETE':'POST');button.dataset.following=String(data.following);button.textContent=data.mutual?'互相关注':data.following?'已关注':'关注';}
    catch(error){button.title=error.message;}finally{button.disabled=false;}
  });
  dialog.addEventListener('click',async event=>{const b=event.target.closest('button,a');if(!b)return;
    if(b.hasAttribute('data-social-close')){dialog.close();return;}
    if(b.dataset.socialTab){sharing=null;mode=b.dataset.socialTab;render();return;}
    try{
      if(b.dataset.socialFollow){b.disabled=true;await api('follow/'+b.dataset.socialFollow,null,b.dataset.following==='true'?'DELETE':'POST');await render();window.refreshProfileSocial?.();}
      if(b.dataset.socialSend){b.disabled=true;await api('messages',{recipientId:Number(b.dataset.socialSend),nodeId:sharing.id||sharing._id,db:window.getCurrentDbParam()||'default'});b.textContent='已发送';dialog.querySelector('.social-status').textContent='知识已发送到好友消息';}
      if(b.dataset.message){await api('messages/read',{id:Number(b.dataset.message)});window.refreshProfileSocial?.();b.closest('.social-message')?.classList.remove('is-unread');}
    }catch(error){dialog.querySelector('.social-status').textContent=error.message;b.disabled=false;}
  });
  window.refreshProfileSocial=async()=>{
    const host=document.querySelector('#accountFixedProfile .account-identity');if(!host)return;
    let controls=host.querySelector('.profile-social-controls');
    if(!controls){controls=document.createElement('div');controls.className='profile-social-controls';controls.innerHTML=[['friends','\u597d\u53cb'],['following','\u5173\u6ce8'],['followers','\u7c89\u4e1d']].map(([key,label])=>`<button type="button" data-profile-social="${key}"><strong data-social-count="${key}">?</strong><span>${label}</span></button>`).join('')+'<button type="button" data-profile-social="messages">\u6d88\u606f <small data-social-unread></small></button>';host.append(controls);}
    try{const data=await api('stats');controls.querySelectorAll('[data-social-count]').forEach(el=>el.textContent=String(data[el.dataset.socialCount]||0));controls.querySelector('[data-social-unread]').textContent=data.unread?String(data.unread):'';}catch{}
  };
  document.addEventListener('click',event=>{const button=event.target.closest('[data-profile-social]');if(button)open(button.dataset.profileSocial);});
  async function unread(){if(document.querySelector('.profile-social-controls'))window.refreshProfileSocial();}
  setInterval(()=>{if(!document.hidden)unread();},30000);window.addEventListener('kb-auth-change',unread);window.refreshProfileSocial();
})();
