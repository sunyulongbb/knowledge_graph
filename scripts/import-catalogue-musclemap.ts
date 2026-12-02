import {EnterpriseKnowledgeStore,ArangoElasticsearchSync} from '../src/server/enterprise-knowledge';
import {edgeDocuments,ElasticsearchClient} from '../src/server/arangodb';
const store=EnterpriseKnowledgeStore.configured(),database='project_20261202_pfnlpk';
const records=new Map<string,any>();for(const f of new Bun.Glob('*.json').scanSync('data/catalogue/exercises')){const r=await Bun.file('data/catalogue/exercises/'+f).json();records.set(r.id,r);}
const zh:Record<string,string>={'lats':'背阔肌','biceps':'肱二头肌','rear-delts':'三角肌后束','forearm':'前臂肌群','trapezius':'斜方肌','triceps':'肱三头肌','chest':'胸肌','front-delts':'三角肌前束','quadriceps':'股四头肌','gluteal':'臀肌','adductors':'内收肌','hamstring':'腘绳肌','calves':'小腿肌群','upper-back':'上背部肌群','serratus':'前锯肌','lower-back':'下背部肌群','abs':'腹肌','obliques':'腹斜肌','hip-flexors':'髋屈肌'};
const definitions=[['primaries','主要肌群','Primary muscles'],['secondaries','辅助肌群','Secondary muscles'],['weights','肌群权重','Muscle weights']];
const updates:any[]=[];const edges:any[]=[];
for(const [id,record]of records){let row=record;const seen=new Set();while(!row.muscleMap&&row.variantOf&&!seen.has(row.id)){seen.add(row.id);row=records.get(row.variantOf);if(!row)throw Error('Missing variant');}if(!row.muscleMap)continue;
 const map=row.muscleMap;for(const value of Object.values(map.weights||{}))if(typeof value!=='number'||value<0||value>1)throw Error('Invalid weight');
 const nodeId='catalogue:'+id;const attrs:any[]=[];
 for(const [field,name]of definitions){const value=field==='weights'?Object.entries(map.weights||{}).map(([key,weight])=>`${zh[key]||key} / ${key}: ${weight}`).join('\n'):(map[field]||[]).map((key:string)=>`${zh[key]||key} / ${key}`).join('、');
 attrs.push({id:`attr/catalogue-${id}-musclemap-${field}`,node_id:nodeId,key:'property/catalogue-musclemap-'+field,value,datatype:'string',property_name_snapshot:name,statement_json:JSON.stringify({property:'property/catalogue-musclemap-'+field,datatype:'string',snaktype:'value',value})});}
 edges.push(...edgeDocuments({id:nodeId},attrs));updates.push({id:nodeId,map});
}
await store.transaction(database,async trx=>{
 const schema=await store.importSchema(database,trx);if(!schema)throw Error('Missing schema');
 for(const [field,name,en]of definitions){const id='property/catalogue-musclemap-'+field;const existing=schema.properties.find((p:any)=>p.id===id);const property={id,name,labels:{zh:name,en},datatype:'string',valuetype:'string',status:'active',project_id:45};if(existing)Object.assign(existing,property);else schema.properties.push(property);if(!schema.ontology_properties.some((p:any)=>p.ontology_id==='ontology/catalogue-exercise'&&p.property_id===id))schema.ontology_properties.push({ontology_id:'ontology/catalogue-exercise',property_id:id});}
 const headers={'x-arango-trx-id':trx};
 for(let i=0;i<edges.length;i+=200){const {body}=await store.client.database(database,'/_api/document/link?overwriteMode=replace',{method:'POST',headers,body:JSON.stringify(edges.slice(i,i+200))});if(body.some((r:any)=>r.error))throw Error('属性写入失败');}
 await store.query(database,'FOR item IN @updates FOR doc IN entity FILTER doc.id == item.id UPDATE doc WITH {catalogue:MERGE(doc.catalogue,{muscleMap:item.map})} IN entity',{updates},trx);
 const {body}=await store.client.database(database,'/_api/document/knowledge_schema?overwriteMode=replace',{method:'POST',headers,body:JSON.stringify([{_key:'definitions',...schema}])});if(body.some((r:any)=>r.error))throw Error('Schema write failed');
},['knowledge_schema']);
console.log(JSON.stringify({exercises:updates.length,attributes:edges.length}));
if(process.env.ELASTICSEARCH_URL){const sync=new ArangoElasticsearchSync(store,new ElasticsearchClient({url:process.env.ELASTICSEARCH_URL}));console.log(JSON.stringify({indexed:await sync.flush(database)}));}
console.log(JSON.stringify(await store.query(database,"FOR e IN link FILTER STARTS_WITH(e.property_id,'property/catalogue-musclemap-') COLLECT property=e.property_id WITH COUNT INTO count RETURN {property,count}")));
