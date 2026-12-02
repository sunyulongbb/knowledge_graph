import {Database} from 'bun:sqlite';
import {mkdir,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {EnterpriseKnowledgeStore} from '../src/server/enterprise-knowledge';
import {documentKey} from '../src/server/arangodb';
const target='project_20261202_pfnlpk';
const db=new Database('F:/1013/data/app.sqlite',{readonly:true});
const project:any=db.query('SELECT id,name,owner_user_id FROM projects WHERE name=?').get(target);if(!project)throw Error('应用不存在');
const owner:any=db.query('SELECT id,username FROM users WHERE id=?').get(project.owner_user_id);if(!owner)throw Error('所有者不存在');
const store=EnterpriseKnowledgeStore.configured();
const source=resolve('data/catalogue');const translations=await Bun.file(resolve(source,'i18n/zh.json')).json();
const records=new Map<string,any>();for(const f of new Bun.Glob('*.json').scanSync(resolve(source,'exercises'))){const row=await Bun.file(resolve(source,'exercises',f)).json();records.set(row.id,row);}
function base(id:string,seen=new Set<string>()):any{if(seen.has(id))throw Error('循环变体 '+id);seen.add(id);const row=records.get(id);if(!row)throw Error('缺少基础动作 '+id);return row.variantOf?{...base(row.variantOf,seen),...row}:row;}
const parts:any={'waist':'腰腹','upper arms':'上臂','back':'背部','chest':'胸部','upper legs':'大腿','shoulders':'肩部','lower arms':'前臂','lower legs':'小腿','neck':'颈部','full body':'全身','cardio':'有氧'};
const equipment:any={'body weight':'自重','band':'弹力带','cable':'绳索器械','leverage machine':'杠杆器械','assisted':'辅助训练','medicine ball':'药球','stability ball':'健身球','barbell':'杠铃','rope':'绳索','dumbbell':'哑铃','ez barbell':'曲杆杠铃','kettlebell':'壶铃','olympic barbell':'奥林匹克杠铃','weighted':'负重','bosu ball':'波速球','sled machine':'滑橇器械','smith machine':'史密斯机','wheel roller':'健腹轮','trap bar':'六角杠铃','resistance band':'阻力带','landmine':'地雷杆','weight plate':'杠铃片','sandbag':'沙袋','macebell':'钢锤','suspension trainer':'悬挂训练器','roller':'滚筒','hammer':'锤','stationary bike':'固定自行车','upper body ergometer':'上肢功率车','elliptical machine':'椭圆机','skierg machine':'滑雪机','stepmill machine':'爬楼机','tire':'轮胎','massage ball':'按摩球'};
const resolved=[...records.keys()].sort().map(id=>{const row=base(id);let zh=translations[id];if(!zh?.name){let cursor=records.get(id);while(cursor?.variantOf){cursor=records.get(cursor.variantOf);if(translations[cursor?.id]?.name){zh=translations[cursor.id];break;}}}if(!zh?.name)throw Error('缺少中文 '+id);return {id,row,zh};});
console.log(JSON.stringify({validated:resolved.length,projectId:project.id,variants:[...records.values()].filter(x=>x.variantOf).length}));
await store.ensureImportSchema(target);
const schema=await store.importSchema(target)||{classes:[],ontologies:[],properties:[],ontology_properties:[]};
for(const [en,zh]of Object.entries(parts)){const id='class/catalogue/'+en.replaceAll(' ','-');if(!schema.classes.some((r:any)=>r.id===id))schema.classes.push({id,name:zh,labels:{zh,en},parent_id:null,project_id:project.id,sort_order:schema.classes.length+1});}
const existing=await store.query(target,"FOR doc IN entity FILTER STARTS_WITH(doc.id,'catalogue:') RETURN doc");const previous=new Map(existing.map(doc=>[doc.id,doc]));
const nodes=[];
for(const {id,row,zh}of resolved){
  const urls:any={};for(const [kind,folder,ext]of [['images','still','webp'],['videos','clip','mp4']]){
    const file=resolve(source,'media',folder,id+'.'+ext);if(!await Bun.file(file).exists())throw Error('媒体缺失 '+file);
    const destination=resolve('uploads',String(project.id),kind==='images'?'node-images':'node-videos','catalogue');await mkdir(destination,{recursive:true});await copyFile(file,resolve(destination,id+'.'+ext));urls[kind]=[`/static/uploads/${project.id}/${kind==='images'?'node-images':'node-videos'}/catalogue/${id}.${ext}`];
  }
  const markdown=(lang:string)=>{const value=lang==='zh'?zh:row;return `## ${lang==='zh'?'动作概述':'Overview'}\n\n${value.description||''}\n\n## ${lang==='zh'?'训练信息':'Training information'}\n\n- ${lang==='zh'?'训练部位':'Body part'}: ${lang==='zh'?parts[row.bodyPart]||row.bodyPart:row.bodyPart}\n- ${lang==='zh'?'器械':'Equipment'}: ${lang==='zh'?equipment[row.equipment]||row.equipment:row.equipment}\n\n## ${lang==='zh'?'动作步骤':'Instructions'}\n\n${(value.instructions||[]).map((text:string,i:number)=>`${i+1}. ${text}`).join('\n\n')}`;};
  const input={id:'catalogue:'+id,labels:{zh:zh.name,en:row.name},descriptions:{zh:zh.description||'',en:row.description||''},wiki_md_by_language:{zh:markdown('zh'),en:markdown('en')},...urls,categoryIds:['class/catalogue/'+row.bodyPart.replaceAll(' ','-')],visibility:'public'};
  const node=store.patch(previous.get(input.id)||null,input,project.id,owner);node._key=documentKey(input.id);node.catalogue={sourceId:id,variantOf:records.get(id)?.variantOf||null,bodyPart:row.bodyPart,equipment:row.equipment,target:row.target,secondaryMuscles:row.secondaryMuscles||[],category:row.category,hold:row.hold||false,track:row.track||null,needs:row.needs||[],source:'openGym catalogue'};nodes.push(node);
}
await store.transaction(target,async trx=>{
 const headers={'x-arango-trx-id':trx};
 for(let i=0;i<nodes.length;i+=200){const {body}=await store.client.database(target,'/_api/document/entity?overwriteMode=replace',{method:'POST',headers,body:JSON.stringify(nodes.slice(i,i+200))});if(!Array.isArray(body)||body.some(r=>r.error))throw Error('写入失败');console.log('已写入 '+Math.min(i+200,nodes.length));}
 const {body}=await store.client.database(target,'/_api/document/knowledge_schema?overwriteMode=replace',{method:'POST',headers,body:JSON.stringify([{_key:'definitions',...schema}])});if(body.some((r:any)=>r.error))throw Error('分类写入失败');
},['knowledge_schema']);
console.log(JSON.stringify({imported:nodes.length,media:nodes.length*2,verification:await store.query(target,"RETURN LENGTH(FOR doc IN entity FILTER STARTS_WITH(doc.id,'catalogue:') RETURN 1)")}));
