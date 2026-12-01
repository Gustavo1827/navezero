'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),Sab=require('../assets/sabotage-rules');
const a=html.indexOf('const MAP_LIBRARY='),b=html.indexOf('\n};\nfunction loadMapSelection',a)+3;
const maps=vm.runInNewContext(html.slice(a,b)+';MAP_LIBRARY');

test('Cafeteria e Enfermaria têm portas físicas independentes nas respectivas saídas',()=>{
 const cat=Sab.catalog(maps.nave),med=cat.doors.find(d=>d.sourceId==='d_med_cafe'&&d.roomId==='med'),cafe=cat.doors.find(d=>d.sourceId==='d_med_cafe'&&d.roomId==='cafe');
 assert.ok(med&&cafe);assert.equal(med.roomGate,undefined);assert.notEqual(med.id,cafe.id);assert.deepEqual([med.x,med.y,med.w,med.h],[14,6,1,4]);assert.deepEqual([cafe.x,cafe.y,cafe.w,cafe.h],[22,6,1,4]);
 for(let x=15;x<22;x++)assert.ok(!cat.doors.some(d=>x>=d.x&&x<d.x+d.w&&6>=d.y&&6<d.y+d.h),'o corredor entre as duas portas permanece livre');
});

test('sabotagens de salas vizinhas coexistem e cada porta pode ser aberta separadamente',()=>{
 const cat=Sab.catalog(maps.nave),state=Sab.create('nave'),med=cat.groups.find(g=>g.id==='med'),cafe=cat.groups.find(g=>g.id==='cafe');
 assert.equal(Sab.lock(state,cat,'med',null,1000),true);assert.equal(Sab.lock(state,cat,'cafe',null,1000),true);
 const medDoor=cat.doors.find(d=>d.roomId==='med'&&d.sourceId==='d_med_cafe'),cafeDoor=cat.doors.find(d=>d.roomId==='cafe'&&d.sourceId==='d_med_cafe');
 assert.ok(state.locks[medDoor.id]);assert.ok(state.locks[cafeDoor.id]);assert.notEqual(medDoor.id,cafeDoor.id);
 assert.equal(Sab.open(state,medDoor.id,2000),true);assert.equal(!!state.locks[medDoor.id],false);assert.equal(!!state.locks[cafeDoor.id],true);
 assert.equal(Sab.reserve(state,'reactor',2100,0),false,'sabotagem crítica não inicia enquanto outra porta continua trancada');
 assert.equal(Sab.open(state,cafeDoor.id,2200),true);assert.equal(Sab.reserve(state,'reactor',2300,0),false,'o cooldown da porta ainda é respeitado');
});

test('uma ativação geral fecha as saídas disponíveis de todos os grupos',()=>{
 const cat=Sab.catalog(maps.nave),state=Sab.create('nave');
 assert.equal(Sab.lockAll(state,cat,1000),true);
 for(const group of cat.groups)for(const doorId of group.doorIds)assert.ok(state.locks[doorId],`${group.id}:${doorId}`);
});

test('todos os mapas preservam portas de descontaminação e referências únicas para colisão',()=>{
 for(const [id,map] of Object.entries(maps)){const cat=Sab.catalog(map),ids=cat.doors.map(d=>d.id);assert.equal(new Set(ids).size,ids.length,id);for(const g of cat.groups)for(const doorId of g.doorIds)assert.ok(cat.doors.some(d=>d.id===doorId),`${id}:${doorId}`);for(const d of map.doors.filter(d=>d.decon))assert.ok(cat.doors.some(x=>x.id===d.id&&x.decon),`${id}:${d.id}`)}
 for(const id of ['nave','nexus']){const map=maps[id],cat=Sab.catalog(map);for(const d of cat.doors.filter(d=>!d.decon)){const room=map.rooms.find(r=>r.id===d.roomId);assert.ok(room);assert.ok(d.x>=room.x&&d.y>=room.y&&d.x+d.w<=room.x+room.w&&d.y+d.h<=room.y+room.h,`${id}:${d.id} precisa ficar na saída da sala`);if(d.w<=d.h)assert.ok(d.x===room.x||d.x+d.w===room.x+room.w,`${id}:${d.id} precisa encostar na saída lateral`);else assert.ok(d.y===room.y||d.y+d.h===room.y+room.h,`${id}:${d.id} precisa encostar na saída superior/inferior`);}}
 const kryos=Sab.catalog(maps.kryos);assert.ok(kryos.doors.some(d=>d.id==='kr_gate_ship_0'),'a porta de entrada do navio deve continuar no mapa, mesmo sem sabotagem');assert.ok(!kryos.groups.some(g=>g.doorIds.includes('kr_gate_ship_0')),'a entrada do navio não deve entrar no sorteio de sabotagens');for(const d of kryos.doors.filter(d=>!d.decon&&d.id!=='kr_gate_ship_0')){const room=maps.kryos.rooms.find(r=>r.id===d.roomId);assert.ok(room?.openings?.some(o=>o.x<d.x+d.w&&o.x+o.w>d.x&&o.y<d.y+d.h&&o.y+o.h>d.y),`${d.id} deve permanecer numa abertura atual do mapa Kyros`)}
});

test('camada das portas durante sabotagem conserva o desenho estreito da referência',()=>{
 const overlay=html.match(/if\(\(G\.sab\.doors\|\|0\)>0\)\{[\s\S]*?\n  \}/)?.[0];assert.ok(overlay);
 assert.ok(overlay.includes('rr(c,x+10,y+2,TILE-20,h-4,6)'));
 assert.ok(!overlay.includes('roomGate'));
});

test('uma porta ocupada não bloqueia a sabotagem independente das outras saídas da sala',()=>{
 const cat=Sab.catalog(maps.nave),state=Sab.create('nave'),group=cat.groups.find(g=>g.id==='med'),blocked=[group.doorIds[0]];
 assert.equal(Sab.lock(state,cat,'med',null,1000,blocked),true);assert.equal(!!state.locks[blocked[0]],false);assert.ok(group.doorIds.slice(1).some(id=>state.locks[id]));
});


test('colisão fecha apenas os tiles das portas e mantém o corredor transitável',()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8'),fn=source.match(/function rebuildWalk\(\)\{[\s\S]*?\n\}/)?.[0];assert.ok(fn);
 const cols=80,rows=60,size=cols*rows,walk=new Uint8Array(size).fill(1),floor=new Uint8Array(size).fill(1),block=new Uint8Array(size),baseWalk=new Uint8Array(size),med={x:14,y:6,w:1,h:4,closed:true},cafe={x:22,y:6,w:1,h:4,closed:true};
 const fillR=(array,x,y,w,h,value)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)array[yy*cols+xx]=value};const context={walk,floor,block,baseWalk,doors:[med,cafe],fillR};vm.runInNewContext(fn,context);context.rebuildWalk();
 assert.equal(walk[8*cols+14],0);assert.equal(walk[8*cols+22],0);for(let x=15;x<22;x++)assert.equal(walk[8*cols+x],1,`corredor x=${x} continua livre`);
 med.closed=false;cafe.closed=false;context.rebuildWalk();assert.equal(walk[8*cols+14],1);assert.equal(walk[8*cols+22],1);
});

test('portas voltam ao estado aberto após o tempo de sabotagem e respeitam interação por proximidade',()=>{
 const cat=Sab.catalog(maps.nave),state=Sab.create('nave'),group=cat.groups.find(g=>g.id==='med'),door=cat.doors.find(d=>d.roomId==='med'&&d.sourceId==='d_med_cafe');
 assert.equal(Sab.lock(state,cat,'med',door.id,1000),true);assert.ok(state.locks[door.id]);assert.equal(Sab.nearby({alive:true,x:door.x*48+24,y:door.y*48+18},door,48),true);assert.equal(Sab.nearby({alive:true,x:door.x*48+24+200,y:door.y*48+18},door,48),false);assert.equal(Sab.nearby({alive:true,vent:'v1',x:door.x*48+24,y:door.y*48+18},door,48),false);
 assert.equal(Sab.expire(state,12000),true);assert.equal(state.locks[door.id],undefined);assert.equal(state.doorCooldowns[door.id],22000);
});
