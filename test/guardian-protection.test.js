'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');

test('cada ataque consome somente uma proteção e preserva as demais, inclusive infinitas',()=>{
 const fn=html.match(/function consumeGuardianProtection\(target,kind='attack',confirmed=false\)\{[\s\S]*?\n\}/)?.[0];assert.ok(fn);
 const target={id:'target',alive:true,x:10,y:20,ai:{}},ownerA={id:'a',guardianTargetId:'target'},ownerB={id:'b',guardianTargetId:'target'},G={gt:5,guardianProtections:{temporary:{ownerId:'a',targetId:'target',until:20},infinite:{id:'infinite-shield',ownerId:'b',targetId:'target',until:null,infinite:true}},guardianBreakSeq:0,guardianBreakFx:[]};
 const context={G,guardianProtectionActive:pr=>!!pr&&(pr.infinite===true||G.gt<Number(pr.until||0)),GUARDIAN_BLOCK_KINDS:new Set(['kill','delayed','parasite','sheriff']),GUARDIAN_SEEN_BREAKS:new Set(),charById:id=>({a:ownerA,b:ownerB}[id]||null),Snd:{roleFx(){}},emitRoleFx(){}};vm.runInNewContext(fn,context);
 assert.equal(context.consumeGuardianProtection(target,'kill'),true);assert.equal(Object.keys(G.guardianProtections).length,1);assert.ok(G.guardianProtections.infinite);assert.equal(ownerA.guardianTargetId,null);assert.equal(ownerB.guardianTargetId,'target');
 assert.equal(context.consumeGuardianProtection(target,'delayed'),true);assert.equal(Object.keys(G.guardianProtections).length,0);assert.equal(ownerB.guardianTargetId,null);
 assert.equal(context.consumeGuardianProtection(target,'parasite'),false,'sem escudo restante, o ataque não é bloqueado');
});

test('proteção temporária expira sem remover proteção infinita ativa',()=>{
 const fn=html.match(/function updateGuardian\(dt\)\{[\s\S]*?\n\}/)?.[0];assert.ok(fn);
 const target={id:'target',alive:true},ownerA={id:'a',guardianTargetId:'target',guardian:false},ownerB={id:'b',guardianTargetId:'target',guardian:false},G={gt:12,chars:[],guardianProtections:{temporary:{ownerId:'a',targetId:'target',until:10},infinite:{id:'infinite-shield',ownerId:'b',targetId:'target',until:null,infinite:true}},guardianBreakFx:[]};
 const context={G,guardianProtectionActive:pr=>!!pr&&(pr.infinite===true||G.gt<Number(pr.until||0)),charById:id=>({target, a:ownerA,b:ownerB}[id]||null),abilityCooldownDelta:()=>0};vm.runInNewContext(fn,context);context.updateGuardian(.1);
 assert.equal(G.guardianProtections.temporary,undefined);assert.ok(G.guardianProtections.infinite);assert.equal(ownerB.guardianTargetId,'target');
});
