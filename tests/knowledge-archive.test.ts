import {expect,test} from 'bun:test';
import {gzipSync,gunzipSync} from 'node:zlib';
import {exportKnowledge,importKnowledge,resourcePath} from '../src/server/knowledge-archive.ts';

test('backup exports only Arango collections and round-trips documents through a transaction',async()=>{
  const writes:any[]=[];
  const collections=[{name:'entity',type:2},{name:'link',type:3},{name:'knowledge_schema',type:2},{name:'_users',type:2,isSystem:true}];
  const store:any={
    client:{database:async(_db:string,path:string,options:any)=>{
      if(path==='/_api/collection')return {body:{result:collections}};
      writes.push({path,options}); return {body:JSON.parse(options.body).map(()=>({error:false}))};
    }},
    transaction:async(_db:string,work:any)=>work('transaction-id'),
    query:async(_db:string,_query:string,vars:any,trx:string)=>{
      expect(trx).toBe('transaction-id');
      return vars['@collection']==='entity'?[{_key:'target',_id:'entity/target',_rev:'old',name:'测试目标'}]:[];
    }
  };
  const bytes=await exportKnowledge(store,'application');
  const archive=JSON.parse(gunzipSync(bytes).toString());
  expect(archive.collections.map((row:any)=>row.name)).toEqual(['entity','link','knowledge_schema']);
  const result=await importKnowledge(store,'application',bytes);
  expect(result.documents).toBe(1);
  const restored=JSON.parse(writes[0].options.body)[0];
  expect(restored).toEqual({_key:'target',name:'测试目标'});
  expect(writes[0].options.headers['x-arango-trx-id']).toBe('transaction-id');
});
test('resource paths reject traversal and foreign paths',()=>{
  for(const path of ['/static/uploads/../../secret','/static/uploads/%2e%2e/secret','/etc/passwd','/static/uploads/C:/secret','/static/uploads/a\\secret'])expect(()=>resourcePath(path)).toThrow();
  expect(resourcePath('/static/uploads/node-videos/test.mp4')).toContain('node-videos');
});
test('import rejects invalid packages and cross-application restores before writing',async()=>{
  const store:any={};
  await expect(importKnowledge(store,'target',gzipSync(JSON.stringify({format:'bad'})))).rejects.toThrow();
  await expect(importKnowledge(store,'target',gzipSync(JSON.stringify({format:'knowledge-archive',version:1,database:'other',collections:[],resources:[]})))).rejects.toThrow('当前应用');
});

test('backup includes JSON-encoded media references and unreferenced application previews',async()=>{
  const {mkdir,rm}=await import('node:fs/promises');
  const project=900000000+Math.floor(Math.random()*100000000);
  const path=`/static/uploads/${project}/node-images/original.png`;
  const preview=`/static/uploads/${project}/node-images/preview.webp`;
  const filename=resourcePath(path),previewFile=resourcePath(preview);
  const {dirname}=await import('node:path');
  await mkdir(dirname(filename),{recursive:true});
  const bytes=Buffer.from([0,1,2,255]);
  try {
    await Bun.write(filename,bytes); await Bun.write(previewFile,'preview-data');
    const store:any={client:{database:async()=>({body:{result:[{name:'entity',type:2}]}})},transaction:async(_db:any,work:any)=>work('trx'),query:async()=>[{_key:'target',images:JSON.stringify([path])}]};
    const packed=JSON.parse(gunzipSync(await exportKnowledge(store,'test',project)).toString());
    expect(packed.resources.map((item:any)=>item.path).sort()).toEqual([path,preview].sort());
    expect(Buffer.from(packed.resources.find((item:any)=>item.path===path).data,'base64')).toEqual(bytes);
    expect(packed.missing).toEqual([]);
    await rm(filename); await rm(previewFile);
    const restoreStore:any={transaction:async(_db:any,work:any)=>work('trx'),client:{database:async(_db:any,path:string,options:any)=>path==='/_api/collection'?{body:{result:[{name:'entity',type:2}]}}:{body:JSON.parse(options.body).map(()=>({error:false}))}}};
    await importKnowledge(restoreStore,'test',gzipSync(JSON.stringify(packed)));
    expect(Buffer.from(await Bun.file(filename).arrayBuffer())).toEqual(bytes);
    expect(await Bun.file(previewFile).text()).toBe('preview-data');
  } finally { await rm(filename,{force:true}); await rm(previewFile,{force:true}); }
});
