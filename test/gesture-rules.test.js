'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../assets/gesture-rules');
const make=()=>({state:'playing',over:false,meeting:null,chars:[{id:'alive',alive:true},{id:'dead',alive:false}]});
test('Mímica mantém botões disponíveis e gestos visíveis em uma partida simulada de 15 minutos',()=>{
 const state=R.create(),snapshot=make(),duration=15*60*1000,cooldown=5,intervalMs=5000;let now=1_800_000_000_000,uses=0,lastSeq=0;
 for(;now<1_800_000_000_000+duration;now+=intervalMs){assert.equal(R.apply(state,snapshot,'alive',{kind:'wave'},now,cooldown),true,'uso '+uses+' deve passar após a recarga');assert(state.seq>lastSeq);lastSeq=state.seq;const shown=R.view(state,'alive',snapshot,now+4999);assert.equal(shown.active.alive?.kind,'wave');assert.equal(R.view(state,'alive',snapshot,now+5000).active.alive,undefined);R.sync(state,snapshot,now+intervalMs);uses++}
 assert(uses>=179);
 snapshot.state='meeting';snapshot.meeting={phase:'discuss'};R.sync(state,snapshot,now);assert.equal(R.context(snapshot),'meeting');assert.equal(R.apply(state,snapshot,'alive',{kind:'palm'},now,cooldown),true);assert(R.view(state,'dead',snapshot,now).active.alive,'gesto de reunião continua visível aos mortos');assert.equal(R.apply(state,snapshot,'dead',{kind:'wave'},now,cooldown),false,'jogador morto não envia gesto em reunião');
 snapshot.state='playing';snapshot.meeting=null;R.sync(state,snapshot,now+1);assert.equal(R.context(snapshot),'world');assert.equal(Object.keys(state.active).length,0,'mudança de fase encerra gesto anterior');assert.equal(R.apply(state,snapshot,'alive',{kind:'up'},now+intervalMs+1,cooldown),true);
});
