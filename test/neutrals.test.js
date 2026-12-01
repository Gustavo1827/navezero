'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {cleanSettings}=require('../server'),NZNeutralRules=require('../assets/neutral-rules'),NET={inRoom:false};
const source=fs.readFileSync(path.join(__dirname,'../assets/neutrals.js'),'utf8');
const ROLE_KEYS=['jester','worker','pyromancer','child','shifter'];

test('Neutros respeitam o teto, não substituem Infiltrados e só recebem funções elegíveis',()=>{
 const assign=source.match(/ function assign\(\)\{[\s\S]*?\n \}/)[0];
 for(const total of [4,6,9,15]){const G={freePlay:false,chars:Array.from({length:total},(_,id)=>({id,role:id===0?'imp':'crew',function:null}))};G.player=G.chars[1];let classic=true;
  const context={NET,NZNeutralRules,G,roles:ROLE_KEYS.map(id=>({id,maxKey:id+'Max',chanceKey:id+'Chance'})),CFG:{neutrals:Math.floor(total/3),jesterMax:5,jesterChance:100,workerMax:0,workerChance:0,pyromancerMax:0,pyromancerChance:0,childMax:0,childChance:0,shifterMax:0,shifterChance:0},classic:()=>classic};vm.runInNewContext(assign,context);context.assign();assert.equal(G.chars.filter(c=>c.role==='imp').length,1);assert.ok(G.chars.filter(c=>c.role==='neutral').length>=1&&G.chars.filter(c=>c.role==='neutral').length<=Math.floor(total/3));assert.ok(G.chars.filter(c=>c.role==='neutral').every(c=>c.function==='jester'));
  for(const c of G.chars)if(c.role==='neutral'){c.role='crew';c.function=null}context.CFG.jesterChance=0;context.assign();assert.ok(!G.chars.some(c=>c.role==='neutral'),'sem função elegível, não cria Neutros');classic=false;context.assign();assert.ok(!G.chars.some(c=>c.role==='neutral'),'isolado do Esconde-Esconde');
 }
});

test('servidor limita o máximo de Neutros e preserva porcentagens individuais',()=>{
 for(const total of [4,6,9,15]){const cfg=cleanSettings({neutrals:99,jesterMax:99,jesterChance:37,workerMax:99,workerChance:12,pyromancerMax:99,pyromancerChance:0,childMax:99,childChance:44,shifterMax:99,shifterChance:1,impostors:1},total);assert.equal(cfg.neutrals,Math.floor(total/3));for(const id of ROLE_KEYS)assert.equal(cfg[id+'Max'],cfg.neutrals);assert.equal(cfg.impostors,1);assert.equal(cfg.jesterChance,37);assert.equal(cfg.workerChance,12);assert.equal(cfg.childChance,44);assert.equal(cfg.shifterChance,1)}
 assert.equal(cleanSettings({neutrals:3,jesterMax:1},9).jesterMax,1);assert.equal(cleanSettings({neutrals:0,jesterMax:5}).jesterMax,0);
});

test('Hora dos Neutros configura as cinco funções existentes sem alterar as demais opções',()=>{
 const wrapper=source.match(/ const oldPreset=presetConfig;presetConfig=function\(id\)\{[\s\S]*?\n \};/)[0];
 for(const quantity of [1,2,3,5]){const roles=ROLE_KEYS.map(id=>({id,maxKey:id+'Max',chanceKey:id+'Chance'})),base={neutrals:0,...Object.fromEntries(ROLE_KEYS.flatMap(id=>[[id+'Max',0],[id+'Chance',0]])),locChance:100},context={roles,limit:()=>quantity,presetConfig:id=>({...base,locChance:id==='help'?100:0})};vm.runInNewContext(wrapper,context);
  for(const id of ['basic','chaos','help','infiltrados','dead']){const other=context.presetConfig(id);assert.equal(other.neutrals,0);for(const role of ROLE_KEYS){assert.equal(other[role+'Max'],0);assert.equal(other[role+'Chance'],0)}}
  const preset=context.presetConfig('neutrals');assert.equal(preset.neutrals,quantity);for(const role of ROLE_KEYS){assert.equal(preset[role+'Max'],quantity);assert.equal(preset[role+'Chance'],100)}assert.equal(preset.locChance,100);
 }
});

test('configuração preserva pesos percentuais e limita máximos ao teto geral',()=>{
 const helper=source.match(/ function ensureCapacity\(config=CFG\)\{[\s\S]*?\n \}/)[0],roles=ROLE_KEYS.map(id=>({maxKey:id+'Max',chanceKey:id+'Chance'})),context={roles};vm.runInNewContext(helper,context);
 const cfg={neutrals:3,jesterMax:5,jesterChance:37,workerMax:2,workerChance:12,pyromancerMax:1,pyromancerChance:0,childMax:5,childChance:44,shifterMax:0,shifterChance:1};context.ensureCapacity(cfg);assert.equal(cfg.jesterMax,3);assert.equal(cfg.jesterChance,37);assert.equal(cfg.workerChance,12);assert.equal(cfg.childMax,3);assert.equal(cfg.childChance,44);assert.equal(cfg.shifterChance,1);
});

test('sorteio ponderado respeita máximo individual, porcentagem zero e vagas disponíveis',()=>{
 const ids=Array.from({length:15},(_,i)=>String(i)),cfg={neutrals:5,jesterChance:100,jesterMax:1,workerChance:50,workerMax:3,pyromancerChance:25,pyromancerMax:2,childChance:0,childMax:5,shifterChance:0,shifterMax:5};
 let calls=0;const seeded=()=>{calls++;return calls<=ids.length-1?0:calls===ids.length ? .999999 : 0};const plan=NZNeutralRules.createPlan(ids,cfg,seeded);assert.equal(plan.roles.length,5);assert.equal(plan.roles.filter(r=>r==='jester').length,1);assert.equal(plan.roles.filter(r=>r==='worker').length,3);assert.equal(plan.roles.filter(r=>r==='pyromancer').length,1);assert.ok(!plan.roles.includes('child')&&!plan.roles.includes('shifter'));
 const chars=ids.map((id,i)=>({id,role:i<3?'imp':'crew'})),assigned=NZNeutralRules.assignments(plan,chars);assert.equal(Object.keys(assigned).length,5);assert.ok(!Object.keys(assigned).some(id=>Number(id)<3));
 assert.equal(NZNeutralRules.createPlan(ids,{...cfg,workerChance:0},()=>0).roles.length,1);assert.deepEqual(NZNeutralRules.createPlan(ids,{...cfg,jesterChance:0,workerChance:0,pyromancerChance:0}).roles,[]);assert.equal(NZNeutralRules.createPlan(ids,{...cfg,workerMax:0,pyromancerMax:0},()=>0).roles.length,1);
});

