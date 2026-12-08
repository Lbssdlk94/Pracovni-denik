// Static UI inventory: Czech source text stays the stable key. Never scan stored user data.
import {parse} from 'acorn';
import {readdirSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base=fileURLToPath(new URL('../',import.meta.url));
const czech=/[áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]/;
export function collectUI(root=base){
 const found=new Map();
 function add(text,file){text=text.replace(/\s+/g,' ').trim();if((!czech.test(text)&&!(/^[A-Z][A-Za-z0-9 ,.…!?/:()%–+\-]{1,120}$/.test(text)))||text.length>1800||/[<>{}=]/.test(text)||/^(?:https?:|\.\/|SELECT |INSERT |UPDATE |ORDER BY )/.test(text))return;if(!found.has(text))found.set(text,[]);if(!found.get(text).includes(file))found.get(text).push(file);}
 function inspect(value,file){if(!value)return;if(!/[<>]/.test(value)){add(value,file);return;}
  for(const m of value.matchAll(/(?:^|>)([^<>]*)(?=<|$)/g))add(m[1],file);
  for(const m of value.matchAll(/(?:placeholder|aria-label|title)=["']([^"']*)["']/g))add(m[1],file);
 }
 for(const dir of ['web','worker'])for(const name of readdirSync(root+dir)){
  if(['app-brand.js','company-bootstrap.js'].includes(name)||!name.endsWith('.js')||/^(i18n|leaflet|jspdf|barcode-vendor)/.test(name)||/pdf|export/.test(name))continue;
  const file=dir+'/'+name,source=readFileSync(root+file,'utf8');let ast;try{ast=parse(source,{ecmaVersion:'latest',sourceType:'module'});}catch(e){throw Error(file+': '+e.message);}
  function shape(node){if(node?.type==='Literal'&&typeof node.value==='string')return node.value;if(node?.type==='TemplateLiteral')return node.quasis.map((q,i)=>q.value.cooked+(i<node.expressions.length?'ZXVAR':'' )).join('');if(node?.type==='BinaryExpression'&&node.operator==='+')return shape(node.left)+shape(node.right);return 'ZXVAR';}
  function walk(node){if(!node||typeof node!=='object')return;if(node.type==='Literal'&&typeof node.value==='string')inspect(node.value,file);if(node.type==='TemplateElement')inspect(node.value.cooked,file);if(node.type==='TemplateLiteral'||node.type==='BinaryExpression'&&node.operator==='+'){let n=0;inspect(shape(node).replace(/(?:ZXVAR)+/g,()=> '__VAR_'+(n++)+'__'),file);}for(const [key,val]of Object.entries(node))if(!['start','end','loc','raw'].includes(key)){if(Array.isArray(val))val.forEach(walk);else walk(val);}}
  walk(ast);
 }
 return Object.fromEntries([...found].sort(([a],[b])=>a.localeCompare(b,'cs')));
}
if(process.argv[1]===fileURLToPath(import.meta.url))console.log(JSON.stringify(collectUI(),null,2));
