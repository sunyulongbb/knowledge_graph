import {EnterpriseKnowledgeStore,ArangoElasticsearchSync} from '../src/server/enterprise-knowledge';
import {ElasticsearchClient} from '../src/server/arangodb';
const store=EnterpriseKnowledgeStore.configured(),database='project_20261202_pfnlpk';
const zh:Record<string,string>={'abdominals':'腹肌','adductors':'内收肌','ankle stabilizers':'踝关节稳定肌','ankles':'踝部','back':'背部肌群','biceps':'肱二头肌','brachialis':'肱肌','calves':'小腿肌群','chest':'胸肌','core':'核心肌群','feet':'足部','forearms':'前臂肌群','front delts':'三角肌前束','glutes':'臀肌','grip muscles':'握力肌群','groin':'腹股沟肌群','hamstrings':'腘绳肌','hands':'手部','hip flexors':'髋屈肌','inner thighs':'大腿内侧肌群','latissimus dorsi':'背阔肌','lats':'背阔肌','lower abs':'下腹肌群','lower back':'下背部肌群','obliques':'腹斜肌','quadriceps':'股四头肌','rear delts':'三角肌后束','rhomboids':'菱形肌','rotator cuff':'肩袖肌群','shins':'胫前肌群','side delts':'三角肌中束','soleus':'比目鱼肌','sternocleidomastoid':'胸锁乳突肌','trapezius':'斜方肌','traps':'斜方肌','triceps':'肱三头肌','upper back':'上背部肌群','upper chest':'上胸肌群','wrist extensors':'腕伸肌群','wrist flexors':'腕屈肌群','wrists':'腕部'};
const slug=(s:string)=>s.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-');
let created=0,linked=0;
await store.transaction(database,async trx=>{
 const schema=await store.importSchema(database,trx);if(!schema)throw Error('分类定义缺失');
 const classes=new Map(schema.classes.map((row:any)=>[row.id,row]));
 const docs=await store.query(database,"FOR doc IN entity FILTER STARTS_WITH(doc.id,'catalogue:') RETURN {key:doc._key,part:doc.catalogue.bodyPart,muscles:doc.catalogue.secondaryMuscles,classes:doc.class_ids}",{},trx);
 for(const doc of docs){
   const parent='class/catalogue/'+slug(doc.part);if(!classes.has(parent))throw Error('缺少父分类 '+doc.part);
   const ids=[];
   for(const muscle of new Set<string>(doc.muscles||[])){
     if(!zh[muscle])throw Error('缺少肌群翻译 '+muscle);
     const id=parent+'/secondary/'+slug(muscle);ids.push(id);
     if(!classes.has(id)){const row={id,name:zh[muscle],labels:{zh:zh[muscle],en:muscle},description:'辅助参与训练的肌群',descriptions:{zh:'辅助参与训练的肌群',en:'Secondary muscle involved in the exercise'},parent_id:parent,project_id:45,sort_order:schema.classes.length+1,source:'catalogue.secondaryMuscles'};schema.classes.push(row);classes.set(id,row);created++;}
   }
   linked+=ids.length;
   await store.query(database,'UPDATE @key WITH {class_ids: UNION_DISTINCT(@existing,@ids),updated_at:DATE_ISO8601(DATE_NOW())} IN entity',{key:doc.key,existing:doc.classes||[],ids},trx);
 }
 const {body}=await store.client.database(database,'/_api/document/knowledge_schema?overwriteMode=replace',{method:'POST',headers:{'x-arango-trx-id':trx},body:JSON.stringify([{_key:'definitions',...schema}])});if(body.some((row:any)=>row.error))throw Error('分类保存失败');
},['knowledge_schema']);
console.log(JSON.stringify({created,linked}));
if(process.env.ELASTICSEARCH_URL){const sync=new ArangoElasticsearchSync(store,new ElasticsearchClient({url:process.env.ELASTICSEARCH_URL}));console.log(JSON.stringify({indexed:await sync.flush(database)}));}
console.log(JSON.stringify(await store.query(database,"FOR doc IN entity FILTER STARTS_WITH(doc.id,'catalogue:') FILTER LENGTH(NOT_NULL(doc.catalogue.secondaryMuscles,[])) > 0 FILTER LENGTH(FOR id IN doc.class_ids FILTER CONTAINS(id,'/secondary/') RETURN 1) != LENGTH(UNIQUE(doc.catalogue.secondaryMuscles)) COLLECT WITH COUNT INTO mismatches RETURN {mismatches}")));
