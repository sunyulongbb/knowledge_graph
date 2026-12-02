import {EnterpriseKnowledgeStore} from '../src/server/enterprise-knowledge';
const store=EnterpriseKnowledgeStore.configured(),db='project_20261202_pfnlpk';
const schema=await store.importSchema(db);console.log(JSON.stringify(schema?.classes.map((r:any)=>({id:r.id,name:r.name,parent:r.parent_id}))));
console.log(JSON.stringify(await store.query(db,"FOR d IN entity FILTER STARTS_WITH(d.id,'catalogue:') FOR muscle IN NOT_NULL(d.catalogue.secondaryMuscles,[]) COLLECT name=muscle WITH COUNT INTO count RETURN {name,count}")));
