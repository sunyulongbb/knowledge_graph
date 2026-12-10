import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
const source=readFileSync('public/assets/scripts/application-pages.js','utf8');
const card=source.slice(source.indexOf('  function homeWaterfallCard('),source.indexOf('  function homeKnowledgeCard('));
test('recommendation layout and category helpers exist and accept incomplete knowledge records',()=>{
 const helpers=source.slice(source.indexOf("  let recommendationLayout ="),source.indexOf('  function homeWaterfallCard('));
 const api=new Function('localStorage','homeVisibleNodes','escape',helpers+';return {layout:recommendationLayout,context:recommendationContext};')(
  {getItem:()=> 'list'},[{id:'b',name:'Related',categoryIds:['c']}],(value:any)=>String(value));
 expect(api.layout).toBe('list');
 expect(api.context({id:'a',categoryIds:['c'],categoryLabels:['Category']})).toContain('Related');
 expect(api.context({id:'a',categories:'invalid'})).toBe('');
 const html=readFileSync('public/index.html','utf8');
 expect((html.match(/<script src="\/assets\/scripts\/application-pages.js\?/g)||[]).length).toBe(1);
});
function render(db:string,node:any,index=0){
 return new Function('window','escape','firstImage','firstVideo','firstCover','knowledgeCardTags','feedPublisherAvatar','recommendationContext',card+';return homeWaterfallCard;')(
  {getCurrentDbParam:()=>db},(value:any)=>String(value),(row:any)=>row.image || '',(row:any)=>row.video || '',()=>'',()=>'',()=>'',()=>'',
 )(node,index);
}
test('recommendation cards prioritize the first images without preloading entire videos',()=>{
 const node={id:'Q1',name:'Example',image:'/image.png',owner_name:'Owner'};
 expect(render('default',node)).toContain('loading="eager" decoding="async"');
 expect(render('default',node)).toContain('fetchpriority="high"');
 expect(render('default',node,6)).toContain('loading="lazy"');
 const immediate=render('project_example',node);
 expect(immediate).toContain('loading="eager" decoding="auto"');
 expect(immediate).toContain('for-you-avatar');
 expect(render('project_example',node,6)).toContain('loading="lazy"');
 expect(immediate).not.toContain('preload="auto"');
 expect(render('project_example',{id:'Q1',name:'Video',video:'/video.mp4'})).toContain('preload="metadata"');
});
test('recommendation page restores the original card presentation',()=>{
 const styles=readFileSync('public/assets/styles/recommendation-refinement.css','utf8');
 expect(styles).toContain('.for-you-card .recommendation-description,.for-you-card .recommendation-category,.for-you-card .recommendation-related{display:none}');
 expect(styles).toContain('.recommendation-toolbar{display:none}');
 expect(styles).not.toContain('.for-you-masonry.is-compact-list');
});
