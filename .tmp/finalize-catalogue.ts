import {EnterpriseKnowledgeStore,ArangoElasticsearchSync} from '../src/server/enterprise-knowledge';
import {ElasticsearchClient} from '../src/server/arangodb';
const store=EnterpriseKnowledgeStore.configured(),database='project_20261202_pfnlpk';
const schema=await store.importSchema(database);if(!schema)throw Error('Missing schema');
const typeId='ontology/catalogue-exercise';
if(!schema.ontologies.some((row:any)=>row.id===typeId))schema.ontologies.push({id:typeId,name:'健身动作',labels:{zh:'健身动作',en:'Exercise'},description:'健身动作与训练步骤',descriptions:{zh:'健身动作与训练步骤',en:'Exercises and training instructions'},project_id:45,parent_id:null});
await store.transaction(database,async trx=>{
 await store.query(database,"FOR doc IN entity FILTER STARTS_WITH(doc.id,'catalogue:') UPDATE doc WITH {type_id:@type,type_ids:[@type],type:@type,updated_at:DATE_ISO8601(DATE_NOW())} IN entity",{type:typeId},trx);
 const {body}=await store.client.database(database,'/_api/document/knowledge_schema?overwriteMode=replace',{method:'POST',headers:{'x-arango-trx-id':trx},body:JSON.stringify([{_key:'definitions',...schema}])});if(body.some((row:any)=>row.error))throw Error('schema write failed');
},['knowledge_schema']);
if(process.env.ELASTICSEARCH_URL){const sync=new ArangoElasticsearchSync(store,new ElasticsearchClient({url:process.env.ELASTICSEARCH_URL}));console.log(JSON.stringify({indexed:await sync.flush(database)}));}
console.log(JSON.stringify(await store.query(database,"LET docs=(FOR doc IN entity FILTER STARTS_WITH(doc.id,'catalogue:') RETURN doc) RETURN {count:LENGTH(docs),bilingual:LENGTH(FOR doc IN docs FILTER doc.labels.zh != null AND doc.labels.en != null AND doc.wiki_md_by_language.zh != null AND doc.wiki_md_by_language.en != null RETURN 1),types:UNIQUE(docs[*].type_id)}")));
