'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),ui=fs.readFileSync(path.join(__dirname,'../assets/neutrals.js'),'utf8');
const keys=['jester','worker','pyromancer','child','shifter'];
test('configuração Neutra usa abas individuais e mantém somente o limite geral na aba de configurações',()=>{
 const newer=fs.readFileSync(path.join(__dirname,'../assets/new-neutrals.js'),'utf8');
 assert.doesNotMatch(html,/cfgFunctionTab==='neutrals'/);
 assert.doesNotMatch(ui,/btnNeutralSection|cfgFunctionTab='neutrals'/);
 assert.match(ui,/if\(G\.cfgPage==='settings'\)[\s\S]*row\(box,'neutrals'\)/);
 assert.doesNotMatch(ui,/for\(const role of roles\)\{row\(box,role\.maxKey\)/);
 assert.match(ui,/CFG_ROWS\.push\(\['jesterMax'/);
 for(const id of keys){
  const source=id==='jester'?ui:newer;
  assert.match(source,new RegExp(id+"(?:Max|Chance)"));
  assert.match(html,new RegExp("G\\.cfgFunctionTab==='"+id+"'"));
 }
 assert.match(ui,/0% desativa esta função/);
});

test('todas as configurações neutras são registradas, salvas e sincronizadas',()=>{
 assert.match(ui,/NET_SETTING_KEYS\.push\(key\)/);assert.match(ui,/CFG_DEF\[key\]=value/);assert.match(ui,/saveCfg\(\)/);assert.match(ui,/netNoteRoomSetting\(key,CFG\[key\]\)/);
 for(const id of keys){assert.match(ui,new RegExp(id+'Max'));assert.match(ui,new RegExp(id+'Chance'))}
 assert.match(html,/normalizeCfgCaps\(cfg\)/);
});
