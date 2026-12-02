import {EnterpriseKnowledgeStore} from '../src/server/enterprise-knowledge';
const s=EnterpriseKnowledgeStore.configured();console.log(JSON.stringify(await s.query('project_20261202_pfnlpk',"FOR d IN entity FILTER STARTS_WITH(d.id,'catalogue:') COLLECT target=d.catalogue.target RETURN target")));
