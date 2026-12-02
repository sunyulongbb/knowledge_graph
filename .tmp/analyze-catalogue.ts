import {Database} from 'bun:sqlite';
import {readdir} from 'node:fs/promises';
const db=new Database('F:/1013/data/app.sqlite',{readonly:true});
console.log(JSON.stringify(db.query('SELECT id,name,title,owner_user_id FROM projects WHERE name=?').get('project_20261202_pfnlpk')));
const files=await readdir('data/catalogue/exercises');const zh=await Bun.file('data/catalogue/i18n/zh.json').json();const rows=await Promise.all(files.filter(x=>x.endsWith('.json')).map(x=>Bun.file('data/catalogue/exercises/'+x).json()));
console.log(JSON.stringify({count:rows.length,chineseMissing:rows.filter(x=>!zh[x.id]?.name).length,parts:[...new Set(rows.map(x=>x.bodyPart))],equipment:[...new Set(rows.map(x=>x.equipment))],categories:[...new Set(rows.map(x=>x.category))],pictures:(await readdir('data/catalogue/media/still')).length,videos:(await readdir('data/catalogue/media/clip')).length}));
