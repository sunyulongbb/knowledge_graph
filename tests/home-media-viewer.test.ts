import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/assets/scripts/home-media-viewer.js', import.meta.url), 'utf8');
function setup(play?: (video: any) => Promise<void>, videosOnly = false) {
  let refs: Record<string, any> = {};
  const elements: any[] = [];
  class Element {
    tag: string; children: any[] = []; handlers: Record<string, Function[]> = {}; dataset: any = {}; style: any = { setProperty(key: string, value: string) { Object.assign(this, { [key]: value }); } }; open = false; textContent = ''; value = ''; hidden = false; paused = true; duration = 60; currentTime = 0; isConnected = true;
    classes = new Set<string>();
    classList = { toggle: (name: string, force?: boolean) => { if (force ?? !this.classes.has(name)) this.classes.add(name); else this.classes.delete(name); }, contains: (name: string) => this.classes.has(name) };
    constructor(tag: string) { this.tag = tag; }
    set innerHTML(value: string) { for (const match of value.matchAll(/data-ref="([^"]+)"/g)) { const el = new Element(match[1] === 'seek' ? 'input' : 'div'); el.dataset.ref = match[1]; refs[match[1]] = el; } }
    append(...items: any[]) { this.children.push(...items); items.forEach((item) => item.parentNode = this); }
    replaceChildren(...items: any[]) { this.children = []; if (items.length) this.append(...items); }
    querySelectorAll(selector: string) { if (selector === '[data-ref]') return Object.values(refs); if (selector === 'button') return []; return this.children.filter((el) => el.tag === selector); }
    querySelector(selector: string) {
      if (selector === '.home-reel-rail') { const rail = new Element('aside'); rail.dataset.ref = 'rail'; refs.rail = rail; this.append(rail); return rail; }
      return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(name: string, fn: Function) { (this.handlers[name] ||= []).push(fn); }
    setAttribute() {} removeAttribute() {} load() {} pause() { this.paused = true; } play() { if (play) return play(this); this.paused = false; return Promise.resolve(); }
    show() { this.open = true; } showModal() { this.open = true; } close() { this.open = false; this.handlers.close?.forEach((fn) => fn()); } focus() {}
  }
  const listeners: Record<string,Function> = {};
  const graphRequests:string[]=[];
  const location = { origin: 'https://example.test', search: '?db=mine' };
  const window: any = { location, openKnowledgeRelation:(id:string)=>graphRequests.push(id), getCurrentDbParam:()=> 'mine', kbViewMode:'shorts', authUser:{id:1}, addEventListener(name:string,fn:Function) { listeners[name]=fn; } };
  const body = new Element('body'); body.style.overflow = 'auto';
  const requests: string[] = [];
  const saves:any[]=[];
  const first = { id: 'one', name: '一', images: ['/static/uploads/a.jpg', '/static/uploads/b.jpg'], videos: ['/static/uploads/c.mp4'], covers: ['/static/uploads/c-cover.jpg'] };
  const second = { id: 'two', name: '二', images: ['/static/uploads/d.jpg'], videos: ['/static/uploads/e.mp4'] };
  if (videosOnly) { first.images = []; second.images = []; }
  const document = {
    body, activeElement: new Element('button'), fullscreenElement: null as unknown,
    addEventListener(name: string, fn: Function) { listeners[name] = fn; },
    async exitFullscreen() { this.fullscreenElement = null; listeners.fullscreenchange!(); },
    createElement: (tag: string) => { const el = new Element(tag); elements.push(el); return el; },
  };
  new Function('window', 'document', 'location', 'fetch', 'navigator', source)(window, document, location, async (url: URL, options:any) => {
    if(url.pathname==='/api/kb/nodes/update')saves.push(JSON.parse(options.body));
    requests.push(url.toString());
    return { ok: true, json: async () => url.pathname.startsWith('/api/kb/upload-') ? {url:'/static/uploads/uploaded.'+(url.pathname.endsWith('image')?'png':'mp4')} : url.pathname.endsWith('/random') ? { node: second } : url.pathname === '/api/kb/node' ? { node: url.searchParams.get('id') === 'two' ? second : first } : { comments: [], likeCount: 2 } };
  }, {});
  return { viewer: window.homeKnowledgeMediaViewer, get refs() { return refs; }, document, body, elements, requests, listeners, saves, graphRequests };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('shorts page mounts nonmodal details, retains interactions and cleans up playback', async () => {
  const h = setup(), seen: string[] = [];
  const host: any = { appendChild: (dialog: any) => { dialog.parentNode = host; } };
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }], page: { host, onNodeChange: (id: string) => seen.push(id) } });
  await tick();
  expect(h.viewer.isPage()).toBe(true);
  expect(h.viewer.isEmbedded()).toBe(false);
  expect(h.body.style.overflow).toBe('auto');
  expect(h.requests.some(url => url.includes('/comments'))).toBe(true);
  await h.refs.down.onclick();
  expect(seen).toEqual(['one', 'two']);
  h.viewer.close();
  expect(h.viewer.isPage()).toBe(false);
  h.viewer.open('one'); await tick();
  expect(h.body.style.overflow).toBe('hidden');
});

test('shorts feed removes the top toolbar and overlays its action rail inside the video', async () => {
  const h = setup();
  const host: any = { appendChild: (dialog: any) => { dialog.parentNode = host; } };
  h.viewer.open('one', { nodes: [{ id: 'one' }], page: { host } });
  const dialog = h.elements.find(element => element.tag === 'dialog');
  expect(dialog.classList.contains('is-shorts-feed')).toBe(true);
  expect(h.refs.rail.parentNode).toBe(h.refs.main);
  const styles = readFileSync(new URL('../public/assets/styles/shorts-page.css', import.meta.url), 'utf8');
  expect(styles).toContain('#homeMediaViewer.is-shorts-feed .home-reel-top { display: none; }');
  expect(styles).toContain('#homeMediaViewer.is-shorts-feed .home-reel-rail {');
  expect(styles).toContain('#homeMediaViewer.is-shorts-feed .home-reel-creator-avatar {');
  await tick();
  expect(h.refs.creatorAvatar.parentNode).toBe(h.refs.caption);
  expect(h.refs.tools.hidden).toBe(true);
  expect(h.refs.likeCount.textContent).toBe('2');
  expect(h.refs.commentCount.textContent).toBe('评论');
  expect(h.refs.detailLink.textContent).toBe('一');
  expect(h.refs.playback.hidden).toBe(false);
  expect(h.refs.seek.hidden).toBe(false);
  h.refs.moreTools.onclick();
  expect(h.refs.tools.hidden).toBe(false);
  dialog.handlers.keydown[0]({key:'Escape', preventDefault() {}});
  expect(h.refs.tools.hidden).toBe(true);
  h.refs.moreTools.onclick();
  h.listeners.pointerdown({target:{closest:()=>null}});
  expect(h.refs.tools.hidden).toBe(true);
  h.refs.moreTools.onclick();
  h.refs.mediaIndicators.children[1].onclick();
  expect(h.refs.tools.hidden).toBe(true);
  expect(h.refs.playback.hidden).toBe(true);
  h.refs.moreTools.onclick();
  h.viewer.close();
  expect(dialog.classList.contains('is-shorts-feed')).toBe(false);
  expect(h.refs.rail.parentNode).toBe(dialog);
  expect(h.refs.tools.hidden).toBe(false);
  expect(h.refs.creatorAvatar.parentNode).toBe(h.refs.rail);
  h.viewer.open('one', { nodes: [{ id: 'one' }], page: { host, mode: 'relation' } });
  expect(dialog.classList.contains('is-shorts-feed')).toBe(false);
});

test('shorts keeps an exit control while paging from fullscreen video to an image', async () => {
  const h = setup();
  const host = {
    appendChild() {},
    async requestFullscreen() { h.document.fullscreenElement = host; h.listeners.fullscreenchange!(); },
  };
  h.viewer.open('one', {page: {host}});
  await tick();
  await h.refs.expandVideo.onclick();
  expect(h.document.fullscreenElement).toBe(host);
  h.refs.right.onclick();
  expect(h.refs.seek.hidden).toBe(true);
  expect(h.refs.time.hidden).toBe(true);
  expect(h.refs.playback.hidden).toBe(false);
  await h.refs.expandVideo.onclick();
  expect(h.document.fullscreenElement).toBeNull();
  expect(h.refs.playback.hidden).toBe(true);
});

test('shorts dismisses the action menu on a new node and keeps it separate from comments', async () => {
  const h = setup();
  h.viewer.open('one', {nodes: [{id:'one'}, {id:'two'}], page: {host:{appendChild(){}}}});
  await tick();
  h.refs.moreTools.onclick();
  await h.refs.down.onclick();
  expect(h.refs.tools.hidden).toBe(true);
  expect(h.refs.detailLink.textContent).toBe('二');
  const dialog = h.elements.find(element => element.tag === 'dialog');
  dialog.handlers.click[0]({target:{closest:()=>({dataset:{action:'comment'}})}});
  expect(h.refs.overlay.hidden).toBe(false);
  h.refs.moreTools.onclick();
  expect(h.refs.overlay.hidden).toBe(true);
  expect(h.refs.tools.hidden).toBe(false);
  expect(h.requests.some(url => url.includes('/moreTools'))).toBe(false);
});

test('shorts use clickable carousel indicators for mixed media and blur a video cover behind playback', async () => {
  const h = setup();
  const host: any = { appendChild: (dialog: any) => { dialog.parentNode = host; } };
  h.viewer.open('one', { nodes: [{ id: 'one' }], page: { host } });
  await tick();
  expect(h.refs.mediaIndicators.hidden).toBe(false);
  expect(h.refs.mediaIndicators.children).toHaveLength(3);
  h.refs.mediaIndicators.children[2].onclick();
  expect(h.refs.stage.querySelector('img').src).toBe('/static/uploads/b.jpg');
  expect(h.refs.mediaIndicators.children[2].classes.has('is-active')).toBe(true);
  h.refs.mediaIndicators.children[0].onclick();
  const backdrop = h.refs.stage.children.find((element: any) => element.dataset.videoBackdrop);
  expect(backdrop.src).toBe('/static/uploads/c-cover.jpg');
  expect(h.refs.stage.querySelector('video')).toBeTruthy();
  expect(h.refs.mediaIndicators.children[0].classes.has('is-active')).toBe(true);
  const styles = readFileSync(new URL('../public/assets/styles/shorts-page.css', import.meta.url), 'utf8');
  expect(styles).toContain('#homeMediaViewer.is-shorts-feed .home-reel-media-nav { display: none !important; }');
  expect(styles).toContain('filter: blur(22px);');
});

test('portrait reuses media navigation and receives loaded knowledge on each page', async () => {
  const h = setup(), seen: string[] = [];
  let closed = 0;
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }], portrait: {
    onNodeChange: (node: any) => seen.push(node.id), onClose: () => closed++,
  } });
  await tick();
  expect(seen).toEqual(['one']);
  h.refs.right.onclick(); expect(h.refs.counter.textContent).toBe('2 / 3');
  await h.refs.down.onclick(); expect(seen).toEqual(['one', 'two']);
  await h.refs.up.onclick(); expect(seen).toEqual(['one', 'two', 'one']);
  h.viewer.close(); expect(closed).toBe(1);
  h.viewer.open('two'); await tick(); expect(seen).toHaveLength(3);
});

test('journey follows route in both directions, reports loaded stations and finishes at the boundary', async () => {
  const h = setup(), seen: string[] = [];
  let finished = 0, closed = 0;
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }], journey: {
    onNodeChange: (id: string) => seen.push(id), onFinish: () => finished++, onClose: () => closed++,
  } });
  await tick();
  expect(seen).toEqual(['one']);
  await h.refs.up.onclick(); expect(seen).toEqual(['one']);
  await h.refs.down.onclick(); expect(seen).toEqual(['one', 'two']);
  await h.refs.down.onclick(); expect(finished).toBe(1);
  await h.refs.up.onclick(); expect(seen).toEqual(['one', 'two', 'one']);
  await h.viewer.goTo('outside'); expect(seen).toHaveLength(3);
  await h.viewer.goTo('two'); expect(seen).toEqual(['one', 'two', 'one', 'two']);
  h.viewer.close(); expect(closed).toBe(1);
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }] }); await tick();
  await h.refs.down.onclick();
  expect(seen).toHaveLength(4); expect(finished).toBe(1);
});

test('collects mixed image/video lists safely and deduplicates media', () => {
  const h = setup();
  expect(h.viewer.collectMedia({
    images: '["/static/uploads/a.jpg","javascript:bad","/a.jpg","https://other.test/static/uploads/c.jpg"]',
    image: '/static/uploads/a.jpg', videos: [{ url: '/static/uploads/b.mp4' }],
  })).toEqual([{ kind: 'video', url: '/static/uploads/b.mp4' }, { kind: 'image', url: '/static/uploads/a.jpg' }]);
  expect(h.viewer.textPages('甲乙丙丁', 2)).toEqual(['甲乙', '丙丁']);
});

test('left/right cycle media; old video pauses; close restores page scroll', async () => {
  const h = setup(); h.viewer.open('one'); await tick();
  expect(h.body.style.overflow).toBe('hidden');
  expect(h.refs.counter.textContent).toBe('1 / 3');
  const video = h.refs.stage.querySelector('video'); expect(video.paused).toBe(false);
  h.refs.left.onclick(); expect(video.paused).toBe(true);
  expect(h.refs.counter.textContent).toBe('3 / 3');
  h.refs.right.onclick(); expect(h.refs.counter.textContent).toBe('1 / 3');
  expect(h.refs.stage.querySelector('video').paused).toBe(false);
  h.viewer.close(); expect(h.body.style.overflow).toBe('auto');
});

test('vertical paging stays inside home category and never calls global random endpoint', async () => {
  const h = setup(); h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }], category: '分类甲' }); await tick();
  await h.refs.down.onclick(); await tick();
  expect(h.refs.title.textContent).toBe('二');
  expect(h.refs.identity.textContent).toBe('分类甲');
  expect(h.requests.some((url) => url.includes('/random'))).toBe(false);
  expect(h.requests.some((url) => url.includes('id=two'))).toBe(true);
  await h.refs.up.onclick(); await tick();
  expect(h.refs.title.textContent).toBe('一');
});

test('single-item category never falls back to other application knowledge', async () => {
  const h = setup(); h.viewer.open('one', { nodes: [{ id: 'one' }] }); await tick();
  const before = h.requests.length;
  await h.refs.down.onclick();
  expect(h.requests.length).toBe(before);
  expect(h.refs.status.textContent).toBe('当前分类暂无其他知识');
});

test('slide uses opposite transforms, moves decoded media and removes outgoing page', async () => {
  const h = setup(); h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }] }); await tick();
  const frames: any[] = []; const finished: Function[] = [];
  const animate = (keys: any, options: any) => {
    frames.push({ keys, options });
    return { finished: new Promise((resolve) => finished.push(resolve)), cancel() {} };
  };
  const oldMedia = [...h.refs.stage.children];
  h.refs.stage.childNodes = oldMedia;
  let moved: any[] = [], removed = false;
  const departing = { classList: { add() {} }, setAttribute() {},
    querySelector: () => ({ replaceChildren: (...items: any[]) => { moved = items; h.refs.stage.children = []; } }),
    querySelectorAll: () => [], animate, remove() { removed = true; } };
  h.refs.main.cloneNode = () => departing;
  h.refs.main.animate = animate;
  const page = h.refs.down.onclick(); await tick();
  expect(moved).toEqual(oldMedia);
  expect(frames[0].keys[1].transform).toBe('translate3d(0,-100%,0)');
  expect(frames[1].keys[0].transform).toBe('translate3d(0,100%,0)');
  expect(frames[0].options.duration).toBe(300);
  const requests = h.requests.length;
  await h.refs.down.onclick(); expect(h.requests.length).toBe(requests);
  finished.forEach((resolve) => resolve()); await page;
  expect(removed).toBe(true);
});

test('up traverses history without random fallback and opening a new card resets history', async () => {
  const h = setup(); const options = { nodes: [{ id: 'one' }, { id: 'two' }] };
  h.viewer.open('one', options); await tick();
  const initialRequests = h.requests.length;
  await h.refs.up.onclick();
  expect(h.requests.length).toBe(initialRequests);
  expect(h.refs.status.textContent).toBe('已经是本次浏览的第一条知识');
  await h.refs.down.onclick(); // one -> two
  await h.refs.down.onclick(); // two -> one
  await h.refs.up.onclick(); expect(h.refs.title.textContent).toBe('二');
  await h.refs.up.onclick(); expect(h.refs.title.textContent).toBe('一');
  const requests = h.requests.length;
  await h.refs.up.onclick(); expect(h.requests.length).toBe(requests);
  await h.refs.down.onclick();
  h.viewer.close(); h.viewer.open('two', options); await tick();
  const reopened = h.requests.length;
  await h.refs.up.onclick(); expect(h.requests.length).toBe(reopened);
});

test('detail videos autoplay with sound by default and reopening restores sound default', async () => {
  const h = setup(); h.viewer.open('one'); await tick();
  const video = h.refs.stage.querySelector('video');
  expect(video.autoplay).toBe(true); expect(video.muted).toBe(false); expect(video.paused).toBe(false);
  h.refs.mute.onclick(); expect(video.muted).toBe(true);
  h.viewer.close(); h.viewer.open('one'); await tick();
  expect(h.refs.stage.querySelector('video').muted).toBe(false);
});

for (const name of ['AbortError', 'NotAllowedError', 'NotSupportedError']) {
  test(`play rejection distinguishes ${name}`, async () => {
    const h = setup(() => Promise.reject(Object.assign(new Error(name), { name })));
    h.viewer.open('one'); await tick();
    const status = h.refs.status.textContent;
    if (name === 'AbortError') expect(status).toBe('');
    if (name === 'NotAllowedError') expect(status).toContain('浏览器暂未允许');
    if (name === 'NotSupportedError') expect(status).toContain('格式或编码');
  });
}

test('late rejection from outgoing video cannot overwrite the new page status', async () => {
  let rejectPlay: (error: any) => void = () => {};
  const h = setup(() => new Promise((_, reject) => { rejectPlay = reject; }));
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }] }); await tick();
  const rejectOutgoing = rejectPlay;
  await h.refs.down.onclick();
  rejectOutgoing(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
  await tick();
  expect(h.refs.title.textContent).toBe('二');
  expect(h.refs.status.textContent).toBe('');
});


test('vertical paging automatically falls back to muted playback and retries sound on the next page', async () => {
  const attempts: boolean[] = [];
  let allowSound = false;
  const h = setup(async (video) => {
    attempts.push(video.muted);
    if (!video.muted && !allowSound) throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
    video.paused = false;
  }, true);
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }] }); await tick();
  expect(attempts).toEqual([false, true]);
  expect(h.refs.stage.querySelector('video').paused).toBe(false);
  expect(h.refs.centerPlay.hidden).toBe(true);
  expect(h.refs.status.textContent).toBe('');
  await h.refs.down.onclick(); await tick();
  expect(attempts).toEqual([false, true, false, true]);
  expect(h.refs.title.textContent).toBe('二');
  expect(h.refs.stage.querySelector('video').paused).toBe(false);
  allowSound = true;
  h.refs.mute.onclick(); await tick();
  expect(h.refs.stage.querySelector('video').muted).toBe(false);
  await h.refs.up.onclick(); await tick();
  expect(h.refs.stage.querySelector('video').paused).toBe(false);
  expect(h.refs.stage.querySelector('video').muted).toBe(false);
});

test('explicit mute persists across vertical paging without attempting sound', async () => {
  const h = setup(undefined, true);
  h.viewer.open('one', { nodes: [{ id: 'one' }, { id: 'two' }] }); await tick();
  h.refs.mute.onclick();
  await h.refs.down.onclick(); await tick();
  expect(h.refs.stage.querySelector('video').muted).toBe(true);
  expect(h.refs.stage.querySelector('video').paused).toBe(false);
});

test('playing hides details and progress; clicking the media reveals them on pause', async () => {
  const h = setup(undefined, true);
  h.viewer.open('one'); await tick();
  expect(h.refs.caption.hidden).toBe(true);
  expect(h.refs.bottom.hidden).toBe(true);
  expect(h.refs.playback.hidden).toBe(true);
  expect(h.refs.seek.hidden).toBe(true);
  h.refs.stage.onclick();
  expect(h.refs.stage.querySelector('video').paused).toBe(true);
  expect(h.refs.caption.hidden).toBe(false);
  expect(h.refs.playback.hidden).toBe(false);
  expect(h.refs.seek.hidden).toBe(false);
  h.refs.stage.onclick(); await tick();
  expect(h.refs.caption.hidden).toBe(true);
  expect(h.refs.playback.hidden).toBe(true);
});

test('image details default to hidden, toggle on click and reset for the next image', async () => {
  const h = setup(); h.viewer.open('one'); await tick();
  h.refs.right.onclick();
  expect(h.refs.stage.querySelector('img').src).toBe('/static/uploads/a.jpg');
  expect(h.refs.caption.hidden).toBe(true);
  expect(h.refs.bottom.hidden).toBe(true);
  h.refs.stage.onclick();
  expect(h.refs.caption.hidden).toBe(false);
  expect(h.refs.bottom.hidden).toBe(false);
  h.refs.stage.onclick();
  expect(h.refs.caption.hidden).toBe(true);
  h.refs.stage.onclick();
  h.refs.right.onclick();
  expect(h.refs.caption.hidden).toBe(true);
  expect(h.refs.playback.hidden).toBe(true);
});

test('canvas mode embeds home viewer, pages only through its feed, and keeps media title visible', async () => {
  const h = setup(), seen:string[]=[]; let closed=0;
  const host:any={appendChild:(dialog:any)=>{dialog.parentNode=host;}};
  h.viewer.open('one',{nodes:[{id:'one'},{id:'two'}],embedded:{host,onNodeChange:(id:string)=>seen.push(id),onClose:()=>closed++}});
  await tick();
  expect(h.viewer.isEmbedded()).toBe(true);
  expect(h.body.style.overflow).toBe('auto');
  expect(h.refs.caption.hidden).toBe(false);
  expect(h.requests.filter(url=>url.includes('/comments'))).toHaveLength(0);
  await h.refs.down.onclick();expect(seen).toEqual(['one','two']);
  await h.refs.down.onclick();expect(seen).toEqual(['one','two','one']);
  await h.refs.up.onclick();expect(seen).toEqual(['one','two','one','two']);
  expect(h.refs.status.textContent).toBe('');
  await h.refs.down.onclick();expect(seen.at(-1)).toBe('one');
  h.viewer.updateFeed([{id:'one'}]);
  const requestCount = h.requests.length;
  await h.refs.down.onclick();await h.refs.up.onclick();
  expect(seen).toHaveLength(5);
  expect(h.requests).toHaveLength(requestCount);
  expect(h.refs.status.textContent).toBe('');
  h.viewer.close();expect(closed).toBe(1);expect(h.viewer.isEmbedded()).toBe(false);
  h.viewer.open('two');await tick();expect(h.body.style.overflow).toBe('hidden');
});

test('shorts pastes images and uploads video as appended media on the current scoped node',async()=>{
  const h=setup();
  h.viewer.open('one',{page:{host:{appendChild() {}}}});await tick();
  let prevented=false;
  const file=new File(['image'],'clipboard.png',{type:'image/png'});
  h.listeners.paste({target:{closest:()=>null},clipboardData:{items:[{kind:'file',type:'image/png',getAsFile:()=>file}]},preventDefault(){prevented=true;}});
  await tick();
  expect(prevented).toBe(true);
  expect(h.saves[0]).toEqual({id:'one',images:['/static/uploads/uploaded.png'],appendImages:true});
  expect(h.refs.stage.children[0].src).toBe('/static/uploads/uploaded.png');
  expect(h.requests.find(url=>url.includes('/upload-image'))).toContain('db=mine');
  h.refs.videoFile.files=[new File(['video'],'clip.mp4',{type:'video/mp4'})];
  await h.refs.videoFile.onchange();
  expect(h.saves[1]).toEqual({id:'one',videos:['/static/uploads/uploaded.mp4'],covers:[''],appendVideos:true,appendCovers:true});
  expect(h.refs.stage.children[0].src).toBe('/static/uploads/uploaded.mp4');
  prevented=false;
  h.listeners.paste({target:{closest:()=>({})},clipboardData:{items:[{kind:'file',type:'image/png',getAsFile:()=>file}]},preventDefault(){prevented=true;}});
  await tick();expect(prevented).toBe(false);expect(h.saves).toHaveLength(2);
});

test('shorts right rail opens relation graph for the currently visible knowledge',async()=>{
  const h=setup();
  h.viewer.open('one',{nodes:[{id:'one'},{id:'two'}],page:{host:{appendChild(){}}}});await tick();
  h.refs.relationGraph.onclick();expect(h.graphRequests).toEqual(['one']);
  await h.refs.down.onclick();h.refs.relationGraph.onclick();expect(h.graphRequests).toEqual(['one','two']);
  h.viewer.close();h.viewer.open('one');await tick();
  h.refs.relationGraph.onclick();expect(h.graphRequests).toEqual(['one','two']);
});

test('relation graph reuses the shorts page viewer and closes the embedded panel locally',async()=>{
 const h=setup();
 h.viewer.open('one',{nodes:[{id:'one'}],page:{host:{appendChild(){}},mode:'relation'}});await tick();
 expect(h.viewer.isRelation()).toBe(true);expect(h.viewer.isPage()).toBe(true);
 h.refs.close.onclick();expect(h.viewer.isRelation()).toBe(false);
});

test('relation close icon invokes panel collapse without closing shared viewer',async()=>{
 const h=setup();let collapsed=0;
 h.viewer.open('one',{nodes:[{id:'one'}],page:{host:{appendChild(){}},mode:'relation',onCollapse:()=>collapsed++}});await tick();
 h.refs.close.onclick();expect(collapsed).toBe(1);expect(h.viewer.isRelation()).toBe(true);
 h.viewer.close();
});

test('shorts autoplays muted only when sound is blocked and allows one-tap unmute', async () => {
  const attempts: boolean[] = [];
  const h = setup(async video => {
    attempts.push(video.muted);
    if (attempts.length === 1) throw Object.assign(new Error('blocked'), {name:'NotAllowedError'});
    video.paused = false;
  });
  h.viewer.open('one', {page:{host:{appendChild(){}}}});
  await tick();
  expect(attempts).toEqual([false,true]);
  expect(h.refs.stage.querySelector('video').paused).toBe(false);
  expect(h.refs.status.textContent).toContain('开启声音');
  h.refs.mute.onclick();
  await tick();
  expect(attempts).toEqual([false,true,false]);
  expect(h.refs.stage.querySelector('video').muted).toBe(false);
  h.viewer.close();
});
