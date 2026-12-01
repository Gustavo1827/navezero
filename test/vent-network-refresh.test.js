'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');

test('rede de dutos é reconstruída quando a configuração atual do mapa muda',()=>{
 const fn=html.match(/function ensureVentNetworkCurrent\(map=MAP_LIBRARY\[ACTIVE_MAP_ID\]\)\{[\s\S]*?\n\}/)?.[0];assert.ok(fn);
 const map={id:'nave',vents:[{id:'a',x:1,y:1},{id:'b',x:2,y:2},{id:'c',x:3,y:3}],ventLinks:[['a','b']]},ctx={MAP_LIBRARY:{nave:map},ACTIVE_MAP_ID:'nave',TILE:48,VENT_NETWORK_SIGNATURE:'',VENT_DEFS:[],VENT_LINKS:[],ventById:{},VENT_ADJ:{}};vm.createContext(ctx);vm.runInContext(fn,ctx);
 assert.equal(ctx.ensureVentNetworkCurrent(),true);assert.deepEqual(Array.from(ctx.VENT_ADJ.a),['b']);assert.deepEqual(Array.from(ctx.VENT_ADJ.c),[]);
 map.ventLinks=[['a','c']];assert.equal(ctx.ensureVentNetworkCurrent(),true);assert.deepEqual(Array.from(ctx.VENT_ADJ.a),['c']);assert.deepEqual(Array.from(ctx.VENT_ADJ.b),[]);
 assert.equal(ctx.ensureVentNetworkCurrent(),false,'não reconstrói desnecessariamente quando a rede não mudou');
});

test('entrada, movimentação e abertura do painel verificam a rede atualizada',()=>{
 assert.match(html,/function enterVent\(ch,v\)\{ensureVentNetworkCurrent\(\);v=v&&ventById\[v\.id\];if\(!v\)return false/);
 assert.match(html,/function ventMove\(ch,toId\)\{\s*ensureVentNetworkCurrent\(\)/);
 assert.match(html,/function enterVent\(ch,v\)\{ensureVentNetworkCurrent\(\);v=v&&ventById\[v\.id\];if\(!v\)return false/);
 assert.match(html,/function refreshVentPanel\(\)\{\s*ensureVentNetworkCurrent\(\)/);
});
