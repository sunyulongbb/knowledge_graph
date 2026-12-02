import {Database} from 'bun:sqlite';
import {EnterpriseKnowledgeStore,ArangoElasticsearchSync} from '../src/server/enterprise-knowledge';
import {edgeDocuments,documentKey,ElasticsearchClient} from '../src/server/arangodb';
const database='project_20261202_pfnlpk',store=EnterpriseKnowledgeStore.configured();
const admin=new Database('F:/1013/data/app.sqlite',{readonly:true});const user:any=admin.query('SELECT id,username FROM users WHERE id=1').get();
const properties=['property/catalogue-bodyPart','property/catalogue-equipment','property/catalogue-target','property/catalogue-musclemap-primaries','property/catalogue-musclemap-secondaries'];
const old=await store.query(database,'FOR e IN link FILTER e.property_id IN @properties RETURN e',{properties});
const aliases:Record<string,string>={'lats':'latissimus-dorsi','latissimus dorsi':'latissimus-dorsi','gluteal':'glutes','hamstring':'hamstrings','forearm':'forearms','abs':'abdominals','quads':'quadriceps','traps':'trapezius','pectorals':'chest','serratus anterior':'serratus','hip-flexors':'hip-flexors'};
const concepts=new Map<string,any>(),edges:any[]=[];
for(const edge of old){
 let raw=edge.attribute?.value ?? edge.value;try{raw=JSON.parse(raw);}catch{}if(typeof raw!=='string')throw Error('Unexpected source attribute');
 const values=raw.split('、').filter(Boolean).map((text:string)=>{const parts=text.split(' / ');if(parts.length!==2)throw Error('Unexpected bilingual value '+text);const [zh,en]=parts;const group=edge.property_id.endsWith('bodyPart')?'body-part':edge.property_id.endsWith('equipment')?'equipment':'muscle';const slug=aliases[en]||en.toLowerCase().replace(/[^a-z0-9]+/g,'-');const id=`catalogue-concept:${group}:${slug}`;
 if(!concepts.has(id))concepts.set(id,{id,name:zh,labels:{zh,en},description:group==='muscle'?'训练肌群':group==='equipment'?'训练器械':'训练部位'});
 return {id,label:zh};});
 const attribute={...edge.attribute,datatype:'wikibase-item',value:JSON.stringify(values.length===1?values[0]:values),statement_json:JSON.stringify({property:edge.property_id,datatype:'wikibase-item',snaktype:'value',value:values.length===1?values[0]:values})};
 edges.push(...edgeDocuments({id:edge.source_id},[attribute]));
}
console.log(JSON.stringify({concepts:concepts.size,sourceAttributes:old.length,relations:edges.length}));
await store.transaction(database,async trx=>{
 const schema=await store.importSchema(database,trx);if(!schema)throw Error('Missing schema');
 const type='ontology/catalogue-concept';if(!schema.ontologies.some((r:any)=>r.id===type))schema.ontologies.push({id:type,name:'训练概念',labels:{zh:'训练概念',en:'Training concept'},project_id:45,parent_id:null});
 for(const property of schema.properties)if(properties.includes(property.id)){property.datatype='wikibase-item';property.valuetype='wikibase-entityid';}
 const ids=[...concepts.keys()];const previous=await store.query(database,'FOR doc IN entity FILTER doc.id IN @ids RETURN doc',{ids},trx);const byId=new Map(previous.map(doc=>[doc.id,doc]));
 const nodes=[...concepts.values()].map(concept=>store.patch(byId.get(concept.id)||null,{...concept,typeId:type,visibility:'public'},45,user));
 const headers={'x-arango-trx-id':trx};
 const write=async(collection:string,docs:any[])=>{for(let i=0;i<docs.length;i+=250){const {body}=await store.client.database(database,`/_api/document/${collection}?overwriteMode=replace`,{method:'POST',headers,body:JSON.stringify(docs.slice(i,i+250))});if(body.some((r:any)=>r.error))throw Error(collection+' write failed');}};
 await write('entity',nodes);
 await store.query(database,'FOR e IN link FILTER e.property_id IN @properties REMOVE e IN link',{properties},trx);
 await write('link',edges);await write('knowledge_schema',[{_key:'definitions',...schema}]);
},['knowledge_schema']);
if(process.env.ELASTICSEARCH_URL){const sync=new ArangoElasticsearchSync(store,new ElasticsearchClient({url:process.env.ELASTICSEARCH_URL}));console.log(JSON.stringify({indexed:await sync.flush(database)}));}
console.log(JSON.stringify(await store.query(database,'FOR e IN link FILTER e.property_id IN @properties COLLECT property=e.property_id AGGREGATE relations=SUM(1),missing=SUM(DOCUMENT(e._to)==null?1:0),self=SUM(e._from==e._to?1:0) RETURN {property,relations,missing,self}',{properties})));
