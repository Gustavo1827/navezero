'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer, rooms, cleanSettings } = require('../server');

function onceMessage(client, predicate, timeout=2500){
  return new Promise((resolve,reject)=>{
    const start=Date.now();
    const timer=setInterval(()=>{const i=client.messages.findIndex(predicate);if(i>=0){clearInterval(timer);resolve(client.messages.splice(i,1)[0]);return}if(Date.now()-start>timeout){clearInterval(timer);reject(new Error('Timeout aguardando mensagem do servidor'))}},10);
  });
}
async function connect(url,name,color='azul'){
  const ws=new WebSocket(url);const client={ws,messages:[]};
  ws.addEventListener('message',e=>{try{client.messages.push(JSON.parse(e.data))}catch{}});
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.send(JSON.stringify({type:'hello',name,color}));
  const welcome=await onceMessage(client,m=>m.type==='welcome');client.id=welcome.id;return client;
}
function send(client,o){client.ws.send(JSON.stringify(o))}
async function closeClient(client){if(!client)return;try{client.ws.close()}catch{}await new Promise(r=>setTimeout(r,30))}

test('hello creates a room immediately after assigning a client id',async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1'});await new Promise(resolve=>app.server.once('listening',resolve));
  const ws=new WebSocket(`ws://127.0.0.1:${app.server.address().port}`),client={ws,messages:[]};
  ws.addEventListener('message',e=>{try{client.messages.push(JSON.parse(e.data))}catch{}});
  t.after(async()=>{await closeClient(client);await new Promise(r=>app.server.close(r));rooms.clear()});
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.send(JSON.stringify({type:'hello',name:'Host',color:'azul',createRoom:{name:'Host',color:'azul',size:4,bots:0,region:'north-america',language:'pt-BR',mode:'classic',privacy:'private'}}));
  const welcome=await onceMessage(client,m=>m.type==='welcome'),created=await onceMessage(client,m=>m.type==='room_state');
  assert.ok(welcome.id);assert.equal(created.room.hostId,welcome.id);assert.equal(created.room.status,'lobby');
});

test('salas, códigos, limite por bots, isolamento de configurações, início e transferência de host', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:25,loadingMs:15});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const port=app.server.address().port,url=`ws://127.0.0.1:${port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});

  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:3,settings:{speed:210,kill:20,crewVision:440,impostors:2,renderDist:950,sheriffCooldown:50,sheriffChance:70,sheriffMax:4,delayedEnabled:1,delayedChance:82,delayedMax:3,delayedDuration:40}});
  const created=await onceMessage(host,m=>m.type==='room_state');
  const code=created.room.code;
  assert.match(code,/^[A-Z0-9]{6}$/);assert.equal(created.room.size,4);assert.equal(created.room.bots,3);assert.equal(created.room.players.length+created.room.bots,4);
  assert.equal(created.room.settings.speed,210);assert.equal(created.room.settings.impostors,1);assert.equal(created.room.settings.renderDist,950);assert.equal(created.room.settings.sheriffCooldown,50);assert.equal(created.room.settings.sheriffChance,70);assert.equal(created.room.settings.sheriffMax,4);assert.equal(created.room.settings.delayedEnabled,1);assert.equal(created.room.settings.delayedChance,82);assert.equal(created.room.settings.delayedMax,3);assert.equal(created.room.settings.delayedDuration,40);
  assert.equal(created.room.botRoster.length,3);
  const norm=n=>String(n||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const allNames=[...created.room.players.map(p=>p.name),...created.room.botRoster.map(b=>b.name)];
  assert.equal(new Set(allNames.map(norm)).size,allNames.length,'nomes de humanos e bots precisam ser únicos por sala');

  const blocked=await connect(url,'Visitante','verde');all.push(blocked);
  send(blocked,{type:'join_room',code});
  const full=await onceMessage(blocked,m=>m.type==='room_error');assert.match(full.message,/lotada/i);
  send(blocked,{type:'join_room',code:'000000'});
  const missing=await onceMessage(blocked,m=>m.type==='room_error');assert.match(missing.message,/inexistente/i);

  send(host,{type:'start_game'});
  const started=await onceMessage(host,m=>m.type==='game_start');assert.equal(started.room.status,'playing');assert.equal(started.room.players.length+started.room.bots,4);

  const host2=await connect(url,'Host Dois','vermelho');all.push(host2);
  send(host2,{type:'create_room',name:'Host Dois',color:'vermelho',size:5,bots:1,settings:{speed:130,kill:40,crewVision:800,impostors:3,renderDist:1000}});
  const created2=await onceMessage(host2,m=>m.type==='room_state');
  assert.notEqual(created2.room.code,code);assert.equal(created2.room.settings.speed,130);
  const visitor=await connect(url,'Visita','verde');all.push(visitor);
  send(visitor,{type:'join_room',code:created2.room.code});
  const joined=await onceMessage(visitor,m=>m.type==='room_state');assert.equal(joined.room.players.length,2);
  assert.equal(joined.room.hostId,host2.id);

  // O tamanho da sala é imutável depois da criação; bots podem ser removidos para liberar vagas.
  send(host2,{type:'set_room',size:6,bots:0,settings:{speed:130,kill:40,crewVision:800}});
  const sizeError=await onceMessage(host2,m=>m.type==='room_error');assert.match(sizeError.message,/não pode ser alterado/i);
  assert.equal(rooms.get(created2.room.code).size,5);
  send(host2,{type:'set_room',bots:0,settings:{speed:130,kill:40,crewVision:800}});
  await onceMessage(visitor,m=>m.type==='room_state'&&m.room.bots===0);
  assert.equal(rooms.get(created2.room.code).settings.speed,130);assert.equal(rooms.get(created2.room.code).settings.impostors,1,'o limite de Infiltrados deve respeitar o tamanho da sala');assert.equal(rooms.get(created2.room.code).settings.renderDist,1000);assert.equal(rooms.get(created2.room.code).settings.sheriffCooldown,50);assert.equal(rooms.get(created2.room.code).settings.sheriffChance,35);assert.equal(rooms.get(created2.room.code).settings.sheriffMax,1);
  assert.equal(rooms.get(code).settings.speed,210,'as configurações de outra sala não devem mudar');

  const third=await connect(url,'Terceiro','amarelo');all.push(third);
  send(third,{type:'join_room',code:created2.room.code});
  const joined3=await onceMessage(third,m=>m.type==='room_state');assert.equal(joined3.room.players.length,3);
  send(host2,{type:'leave_room'});
  const transferred=await onceMessage(visitor,m=>m.type==='room_state'&&m.room.hostId===visitor.id);
  assert.equal(transferred.room.players.length,2);
  await onceMessage(visitor,m=>m.type==='player_left'&&m.playerId===host2.id);
  send(visitor,{type:'leave_room'});
  await new Promise(r=>setTimeout(r,60));
  send(third,{type:'leave_room'});
  await new Promise(r=>setTimeout(r,100));
  assert.equal(rooms.has(created2.room.code),false,'o código deve ser invalidado quando todos saem');
});

test('transferência de host preserva o snapshot completo e permite reiniciar a mesma sala', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:25,loadingMs:15});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:6,bots:3,settings:{speed:180,impostors:2,renderDist:950,sheriffCooldown:50,sheriffChance:85,sheriffMax:2}});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  const botRosterBefore=made.room.botRoster.map(b=>({...b}));
  assert.equal(new Set(botRosterBefore.map(b=>b.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())).size,botRosterBefore.length);
  const guest=await connect(url,'Convidado','verde');all.push(guest);
  send(guest,{type:'join_room',code});await onceMessage(guest,m=>m.type==='room_state');
  const peer=await connect(url,'Segundo convidado','rosa');all.push(peer);send(peer,{type:'join_room',code});await onceMessage(peer,m=>m.type==='room_state');
  send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');await onceMessage(peer,m=>m.type==='game_start');const room=rooms.get(code);
  // A match cannot accept late joiners.
  const late=await connect(url,'Temporizador','rosa');all.push(late);send(late,{type:'join_room',code});
  const lateError=await onceMessage(late,m=>m.type==='room_error');assert.match(lateError.message,/começou|encerrada/i);
  const authoritative={seq:23,state:'playing',gt:12,chars:[
    {id:host.id,name:'Host',color:'azul',role:'imp',function:null,x:100,y:100,alive:true,netKillCd:5},
    {id:guest.id,name:'Convidado',color:'verde',role:'crew',function:'locator',x:140,y:100,alive:true,netKillCd:0},
    {id:peer.id,name:'Segundo convidado',color:'rosa',role:'imp',function:'delayed',x:160,y:100,alive:true,netKillCd:0,netDelayedCd:0},
    ...room.botRoster.slice(0,room.bots).map((bot,i)=>({...bot,role:'crew',function:null,x:180+i*24,y:100,alive:true,netKillCd:0}))
  ],tasks:[],bodies:[],delayedMarks:{[guest.id]:{victimId:guest.id,killerId:peer.id,remaining:12}},sab:{lights:0,reactor:0,comms:0,doors:0,cd:20},doors:[],cfg:{speed:180},killCd:5,trackTarget:null,trackTime:0,trackCd:0,meetCd:20,fixT:0,meeting:null,over:false,winner:null,endReason:'',role:'imp',locator:false,cam:{x:0,y:0},walkVer:0};
  room.assignedRoles=Object.fromEntries(authoritative.chars.map(ch=>[ch.id,{role:ch.role,function:ch.function}]));
  send(host,{type:'state_snapshot',snapshot:authoritative});
  const guestSnapshot=await onceMessage(guest,m=>m.type==='snapshot'&&m.snapshot.seq===23);
  const peerSnapshot=await onceMessage(peer,m=>m.type==='snapshot'&&m.snapshot.seq===23);
  assert.equal(guestSnapshot.snapshot.chars.find(c=>c.id===host.id).role,'crew','o snapshot público esconde o papel de outro jogador');
  assert.equal(peerSnapshot.snapshot.chars.find(c=>c.id===host.id).role,'imp','Infiltrados ainda veem o papel do colega de equipe');
  assert.deepEqual(guestSnapshot.snapshot.delayedMarks,{},'a vítima não recebe o cronômetro privado');
  assert.equal(peerSnapshot.snapshot.delayedMarks[guest.id].remaining,12,'somente o Temporizador que marcou recebe o cronômetro');
  send(host,{type:'leave_room'});
  const transferred=await onceMessage(guest,m=>m.type==='room_state'&&m.room.hostId===guest.id);
  assert.equal(transferred.room.status,'playing');
  const takeover=await onceMessage(guest,m=>m.type==='host_snapshot'&&m.snapshot.seq===23);
  assert.equal(takeover.snapshot.chars.find(c=>c.id===host.id).role,'imp','o novo host recebe a versão autoritativa com papéis completos');
  assert.equal(takeover.snapshot.chars.find(c=>c.id===guest.id).function,'locator');
  assert.equal(takeover.snapshot.delayedMarks[guest.id].remaining,12,'novo host recebe snapshot completo para assumir a autoridade');
  send(guest,{type:'authority_ready',...takeover.handoff});
  await onceMessage(guest,m=>m.type==='player_left'&&m.playerId===host.id);
  await onceMessage(peer,m=>m.type==='player_left'&&m.playerId===host.id);
  const finalSnapshot={...authoritative,seq:24,state:'over',over:true,winner:'crew',endReason:'Fim de teste',chars:authoritative.chars.map(ch=>({...ch,alive:ch.role!=='imp'}))};
  send(guest,{type:'game_end',winner:'crew',reason:'Fim de teste',snapshot:finalSnapshot});
  const result=await onceMessage(peer,m=>m.type==='game_end',4000);
  assert.equal(result.snapshot.state,'over');
  assert.equal(result.snapshot.chars.find(c=>c.id===host.id).role,'imp','o resultado revela os papéis finais para todos');
  const ended=await onceMessage(guest,m=>m.type==='room_state'&&m.room.status==='ended',4000);
  await onceMessage(peer,m=>m.type==='room_state'&&m.room.status==='ended');
  assert.equal(ended.room.hostId,guest.id);
  send(guest,{type:'rematch'});
  const recreated=await onceMessage(guest,m=>m.type==='room_state'&&m.room.status==='lobby'&&m.room.round===1);
  const available=await onceMessage(peer,m=>m.type==='rematch_available'&&m.code===code);assert.equal(available.code,code);
  assert.equal(recreated.room.code,code,'a revanche reutiliza o mesmo código de sala');assert.equal(recreated.room.players.length,1,'só o host permanece até os outros jogadores pedirem para voltar');
  send(peer,{type:'join_room',code,name:'Segundo convidado',color:'rosa'});await onceMessage(peer,m=>m.type==='room_state'&&m.room.status==='lobby'&&m.room.players.some(p=>p.id===peer.id));
  send(guest,{type:'start_game'});
  const restarted=await onceMessage(guest,m=>m.type==='game_start'&&m.rematch===true);await onceMessage(peer,m=>m.type==='game_start'&&m.rematch===true);
  assert.equal(restarted.room.code,code,'a nova partida continua usando o mesmo código');
  assert.equal(restarted.room.round,2);assert.equal(restarted.room.bots,3,'a quantidade de bots deve sobreviver à revanche');assert.equal(restarted.room.settings.impostors,1);assert.equal(restarted.room.settings.renderDist,950);assert.equal(restarted.room.settings.sheriffCooldown,50);assert.equal(restarted.room.settings.sheriffChance,85);assert.equal(restarted.room.settings.sheriffMax,2);
  assert.deepEqual(restarted.room.botRoster.map(({id,name})=>({id,name})),botRosterBefore.map(({id,name})=>({id,name})),'nomes e IDs dos bots devem permanecer estáveis ao reiniciar');
  const colors=[...restarted.room.players,...restarted.room.botRoster].map(p=>p.color);assert.equal(new Set(colors).size,colors.length,'cores dos bots devem evitar conflitos com os humanos após a transferência de host e a revanche');
});

test('revanche continua quando a saída do host deixa exatamente três participantes', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:25,loadingMs:15});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:2,settings:{speed:180}});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  const guest=await connect(url,'Convidado','verde');all.push(guest);send(guest,{type:'join_room',code});await onceMessage(guest,m=>m.type==='room_state');
  send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');
  const snapshot={seq:4,state:'playing',over:false,chars:[{id:host.id,name:'Host',color:'azul',role:'imp',function:null,alive:true},{id:guest.id,name:'Convidado',color:'verde',role:'crew',function:null,alive:true},...rooms.get(code).botRoster.slice(0,rooms.get(code).bots).map(b=>({...b,role:'crew',function:null,alive:true}))],tasks:[],bodies:[],sab:{lights:0,reactor:0,comms:0,doors:0,cd:20},doors:[],cfg:{speed:180},meetCd:20,fixT:0,meeting:null,winner:null,endReason:'',cam:{x:0,y:0},walkVer:0};
  rooms.get(code).assignedRoles=Object.fromEntries(snapshot.chars.map(ch=>[ch.id,{role:ch.role,function:ch.function}]));
  send(host,{type:'state_snapshot',snapshot});await onceMessage(guest,m=>m.type==='snapshot'&&m.snapshot.seq===4);
  send(host,{type:'leave_room'});await onceMessage(guest,m=>m.type==='room_state'&&m.room.hostId===guest.id);const takeover=await onceMessage(guest,m=>m.type==='host_snapshot');send(guest,{type:'authority_ready',...takeover.handoff});await onceMessage(guest,m=>m.type==='player_left'&&m.playerId===host.id);
  send(guest,{type:'game_end',winner:'crew',reason:'Fim',snapshot:{...snapshot,seq:5,state:'over',over:true,winner:'crew',endReason:'Fim',chars:snapshot.chars.map(ch=>({...ch,alive:ch.role!=='imp'}))}});
  await onceMessage(guest,m=>m.type==='room_state'&&m.room.status==='ended',4000);
  send(guest,{type:'rematch'});
  const recreated=await onceMessage(guest,m=>m.type==='room_state'&&m.room.status==='lobby'&&m.room.round===1);assert.equal(recreated.room.players.length+recreated.room.bots,3);assert.equal(recreated.room.code,code);
  send(guest,{type:'start_game'});
  const restarted=await onceMessage(guest,m=>m.type==='game_start'&&m.rematch===true);
  assert.equal(restarted.room.players.length+restarted.room.bots,3);assert.equal(restarted.room.code,code);
});

test('último humano saindo invalida a sala mesmo que ainda existam bots', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:25,loadingMs:15});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:3});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  assert.equal(made.room.players.length+made.room.bots,4);
  send(host,{type:'leave_room'});
  await onceMessage(host,m=>m.type==='left');
  assert.equal(rooms.has(code),false);
  const visitor=await connect(url,'Visitante','verde');all.push(visitor);
  send(visitor,{type:'join_room',code});
  const err=await onceMessage(visitor,m=>m.type==='room_error');assert.match(err.message,/inexistente/i);
});

test('servidor publica o HTML e responde ao health check', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:25,loadingMs:15});
  await new Promise(resolve=>app.server.once('listening',resolve));
  t.after(async()=>{await new Promise(r=>app.server.close(r));rooms.clear()});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const page=await fetch(base);assert.equal(page.status,200);
  const html=await page.text();assert.match(html,/Criar sala/i);assert.match(html,/Entrar na sala/i);
  for(const [name,ext] of [['hide-seek','js'],['how-to-play','js'],['ui-shared','css']]){
    const ref=html.match(new RegExp('assets/'+name+'\\.'+ext+'\\?v=([a-f0-9]+)'));assert.ok(ref,'o HTML precisa invalidar versões antigas de '+ext);
    const asset=await fetch(base+'/'+ref[0]);assert.equal(asset.status,200);assert.equal(asset.headers.get('cache-control'),'no-cache');assert.match(asset.headers.get('content-type'),ext==='css'?/text\/css/:/javascript/);
    const content=await asset.text(),hash=require('node:crypto').createHash('sha256').update(content).digest('hex');assert.ok(hash.startsWith(ref[1]),'a versão do endereço deve corresponder ao conteúdo de '+ext);
  }
  const health=await fetch(base+'/health');assert.equal(health.status,200);assert.equal((await health.json()).ok,true);
});


test('código alfanumérico maiúsculo, tamanho fixo e cancelamento da contagem ao entrar/sair alguém', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:450,loadingMs:25});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:6,bots:3,settings:{speed:215,impostors:2,renderDist:1000}});
  const created=await onceMessage(host,m=>m.type==='room_state');const code=created.room.code;
  assert.match(code,/^[A-Z0-9]{6}$/);assert.equal(created.room.size,6);
  send(host,{type:'set_room',size:7,bots:3});
  const sizeError=await onceMessage(host,m=>m.type==='room_error');assert.match(sizeError.message,/não pode ser alterado/i);
  send(host,{type:'start_game'});
  await onceMessage(host,m=>m.type==='countdown_start');
  const guest=await connect(url,'Convidado','verde');all.push(guest);
  send(guest,{type:'join_room',code:code.toLowerCase()});
  await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);
  await onceMessage(host,m=>m.type==='room_state'&&m.room.status==='lobby'&&m.room.players.length===2);
  await onceMessage(host,m=>m.type==='countdown_cancelled');
  assert.equal(rooms.get(code).status,'lobby');
  send(host,{type:'set_room',bots:2});
  await onceMessage(host,m=>m.type==='room_state'&&m.room.bots===2);
  send(host,{type:'start_game'});
  await onceMessage(host,m=>m.type==='countdown_start');
  send(guest,{type:'leave_room'});
  await onceMessage(host,m=>m.type==='room_state'&&m.room.status==='lobby'&&m.room.players.length===1);
  await onceMessage(host,m=>m.type==='countdown_cancelled');
  assert.equal(rooms.get(code).status,'lobby');assert.equal(rooms.get(code).settings.speed,215);assert.equal(rooms.get(code).settings.impostors,1);assert.equal(rooms.get(code).settings.renderDist,1000,'atualizar somente bots não deve zerar outras configurações');
});


test('configurações do Temporizador respeitam limites e valores padrão', () => {
  const settings=cleanSettings({delayedEnabled:7,delayedChance:140,delayedMax:99,delayedDuration:99});
  assert.equal(settings.delayedEnabled,1);
  assert.equal(settings.delayedChance,100);
  assert.equal(settings.delayedMax,3);
  assert.equal(settings.delayedDuration,40);
  const low=cleanSettings({delayedEnabled:-2,delayedChance:-3,delayedMax:-4,delayedDuration:1});
  assert.equal(low.delayedEnabled,0);
  assert.equal(low.delayedChance,0);
  assert.equal(low.delayedMax,0);
  assert.equal(low.delayedDuration,5);
  const defaults=cleanSettings({});
  assert.equal(defaults.delayedEnabled,0);
  assert.equal(defaults.delayedChance,35);
  assert.equal(defaults.delayedMax,1);
  assert.equal(defaults.delayedDuration,20);
  assert.equal(defaults.ninjaChance,0);
  assert.equal(defaults.ninjaCooldown,25);
  const ninja=cleanSettings({impostors:3,ninjaChance:150,ninjaMax:99,ninjaCooldown:1,ninjaDuration:99});
  assert.equal(ninja.ninjaChance,100);assert.equal(ninja.ninjaMax,3);assert.equal(ninja.ninjaCooldown,10);assert.equal(ninja.ninjaDuration,8);
  assert.equal(cleanSettings({impostors:1,ninjaMax:3}).ninjaMax,1);
  assert.equal(defaults.commsExpanded,0);
  assert.equal(cleanSettings({commsExpanded:1}).commsExpanded,1);
  assert.equal(cleanSettings({commsExpanded:7}).commsExpanded,1);
  assert.equal(cleanSettings({commsExpanded:-1}).commsExpanded,0);
});


test('chat escrito funciona na sala de espera e só é retransmitido aos participantes da própria sala', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:15,loadingMs:10});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const hostA=await connect(url,'Host A','azul');all.push(hostA);
  send(hostA,{type:'create_room',name:'Host A',color:'azul',size:6,bots:3});
  const roomA=await onceMessage(hostA,m=>m.type==='room_state');
  const guestA=await connect(url,'Visitante A','verde');all.push(guestA);
  send(guestA,{type:'join_room',code:roomA.room.code});await onceMessage(guestA,m=>m.type==='room_state');
  const hostB=await connect(url,'Host B','vermelho');all.push(hostB);
  send(hostB,{type:'create_room',name:'Host B',color:'vermelho',size:4,bots:3});
  const roomB=await onceMessage(hostB,m=>m.type==='room_state');
  send(guestA,{type:'room_chat',text:'Olá, sala A!'});
  const [echoA,echoGuest]=await Promise.all([
    onceMessage(hostA,m=>m.type==='room_chat_message'),
    onceMessage(guestA,m=>m.type==='room_chat_message')
  ]);
  assert.equal(echoA.roomCode,roomA.room.code);assert.equal(echoGuest.roomCode,roomA.room.code);
  assert.equal(echoA.text,'Olá, sala A!');assert.equal(echoGuest.name,'Visitante A');
  await new Promise(r=>setTimeout(r,100));
  assert.equal(hostB.messages.some(m=>m.type==='room_chat_message'),false,`a sala ${roomB.room.code} não deve receber mensagens da sala ${roomA.room.code}`);
  send(hostA,{type:'start_game'});await onceMessage(hostA,m=>m.type==='game_start');await onceMessage(guestA,m=>m.type==='game_start');
  send(guestA,{type:'room_chat',text:'Esta mensagem não deve passar durante a partida'});
  const denied=await onceMessage(guestA,m=>m.type==='room_error');assert.match(denied.message,/sala de espera/i);
});

test('canal leve de movimento é retransmitido somente pelo host aos outros jogadores', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:15,loadingMs:10});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:2});
  const made=await onceMessage(host,m=>m.type==='room_state');
  const guest=await connect(url,'Convidado','verde');all.push(guest);
  send(guest,{type:'join_room',code:made.room.code});await onceMessage(guest,m=>m.type==='room_state');
  send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');

  const motion={seq:7,chars:[{id:host.id,x:120.4,y:88.2,face:1,walk:2.1,moving:true,netInputAck:0},{id:guest.id,x:90,y:88,face:-1,walk:1.2,moving:true,netInputAck:3}]};
  send(host,{type:'motion_state',motion});
  const relayed=await onceMessage(guest,m=>m.type==='motion'&&m.motion?.seq===7);
  assert.deepEqual(relayed.motion,motion);

  send(guest,{type:'motion_state',motion:{seq:99,chars:[]}});
  await new Promise(r=>setTimeout(r,80));
  assert.equal(host.messages.some(m=>m.type==='motion'&&m.motion?.seq===99),false,'cliente não-host não pode publicar movimento autoritativo');
});

test('cosméticos são sanitizados e sincronizados para todos somente no lobby', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:20,loadingMs:10});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:2,cosmetics:{hat:'cap_orbital',pet:'drone_pingo',outfit:'tech_vest',visor:'hud_grid'}});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  assert.deepEqual(made.room.players[0].cosmetics,{hat:'cap_orbital',pet:'drone_pingo',outfit:'tech_vest',visor:'hud_grid'});
  const guest=await connect(url,'Guest','verde');all.push(guest);
  send(guest,{type:'join_room',code,cosmetics:{hat:'crown_scrap',pet:'cube_bot',outfit:'command_jacket',visor:'scan_bar'}});
  await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);
  await onceMessage(host,m=>m.type==='room_state'&&m.room.players.length===2);
  send(guest,{type:'set_cosmetics',cosmetics:{hat:'sprout_solar',pet:'beacon_orb',outfit:'utility_belt',visor:'invalido'}});
  const synced=await onceMessage(host,m=>m.type==='room_state'&&m.room.players.find(p=>p.id===guest.id)?.cosmetics?.hat==='sprout_solar');
  assert.deepEqual(synced.room.players.find(p=>p.id===guest.id).cosmetics,{hat:'sprout_solar',pet:'beacon_orb',outfit:'utility_belt',visor:'none'});
  await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.find(p=>p.id===guest.id)?.cosmetics?.hat==='sprout_solar');
  send(host,{type:'start_game'});await onceMessage(guest,m=>m.type==='game_start');
  send(guest,{type:'set_cosmetics',cosmetics:{hat:'none'}});
  const locked=await onceMessage(guest,m=>m.type==='room_error');assert.match(locked.message,/sala de espera/i);
});

test('cores podem mudar no lobby, não podem duplicar e ficam travadas durante a partida', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:20,loadingMs:10});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:2});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  const guest=await connect(url,'Guest','verde');all.push(guest);
  send(guest,{type:'join_room',code,color:'verde'});
  await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);
  await onceMessage(host,m=>m.type==='room_state'&&m.room.players.length===2);

  send(guest,{type:'set_color',color:'rosa'});
  const changed=await onceMessage(host,m=>m.type==='room_state'&&m.room.players.find(p=>p.id===guest.id)?.color==='rosa');
  assert.equal(changed.room.players.find(p=>p.id===guest.id).color,'rosa');
  await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.find(p=>p.id===guest.id)?.color==='rosa');

  send(guest,{type:'set_color',color:'azul'});
  const duplicate=await onceMessage(guest,m=>m.type==='room_error');
  assert.match(duplicate.message,/já está em uso/i);
  assert.equal(rooms.get(code).players.find(p=>p.id===guest.id).color,'rosa');

  send(host,{type:'start_game'});await onceMessage(guest,m=>m.type==='game_start');
  send(guest,{type:'set_color',color:'amarelo'});
  const locked=await onceMessage(guest,m=>m.type==='room_error');
  assert.match(locked.message,/sala de espera/i);
  assert.equal(rooms.get(code).players.find(p=>p.id===guest.id).color,'rosa');
});


test('Faxineiro no servidor nunca excede a quantidade de Infiltrados', () => {
  assert.equal(cleanSettings({impostors:1,cleanerMax:15},15).cleanerMax,1);
  assert.equal(cleanSettings({impostors:2,cleanerMax:15},9).cleanerMax,2);
  assert.equal(cleanSettings({impostors:3,cleanerMax:2},15).cleanerMax,2);
});

test('Parasita no servidor respeita máximo 3 e nunca excede os Infiltrados', () => {
  assert.equal(cleanSettings({impostors:1,parasiteMax:3},15).parasiteMax,1);
  assert.equal(cleanSettings({impostors:2,parasiteMax:3},9).parasiteMax,2);
  assert.equal(cleanSettings({impostors:3,parasiteMax:3},15).parasiteMax,3);
});

test('Instrutor no servidor respeita limites e ignora a antiga duração configurável', () => {
  const {cleanSettings}=require('../server');
  const s=cleanSettings({instructorChance:150,instructorMax:15,instructorCooldown:1,instructorDuration:99},8);
  assert.equal(s.instructorChance,100);
  assert.equal(s.instructorMax,8);
  assert.equal(s.instructorCooldown,20);
  assert.equal(Object.hasOwn(s,'instructorDuration'),false);
});

test('ações online do Instrutor retransmitem seleção e ponto ao host', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:20,loadingMs:10});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:2});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  const guest=await connect(url,'Instrutor Online','verde');all.push(guest);
  send(guest,{type:'join_room',code});await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);await onceMessage(host,m=>m.type==='room_state'&&m.room.players.length===2);
  send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');

  send(guest,{type:'action',action:'instructor_select',targetId:host.id,x:321.5,y:456.25});
  const selected=await onceMessage(host,m=>m.type==='host_command'&&m.command==='instructor_select'&&m.playerId===guest.id);
  assert.equal(selected.targetId,host.id);assert.equal(selected.x,321.5);assert.equal(selected.y,456.25);

  send(guest,{type:'action',action:'instructor_mark',targetId:host.id,x:777.75,y:888.5});
  const marked=await onceMessage(host,m=>m.type==='host_command'&&m.command==='instructor_mark'&&m.playerId===guest.id);
  assert.equal(marked.targetId,host.id);assert.equal(marked.x,777.75);assert.equal(marked.y,888.5);
});

test('Paramédico no servidor respeita limites de configuração e máximo de jogadores', () => {
  const high=cleanSettings({paramedicChance:180,paramedicMax:15,paramedicCooldown:99,paramedicTasksPerUse:9,paramedicMaxUses:8},6);
  assert.equal(high.paramedicChance,100);
  assert.equal(high.paramedicMax,6);
  assert.equal(high.paramedicCooldown,25);
  assert.equal(high.paramedicTasksPerUse,5);
  assert.equal(high.paramedicMaxUses,3);
  const low=cleanSettings({paramedicChance:-5,paramedicMax:-2,paramedicCooldown:1,paramedicTasksPerUse:0,paramedicMaxUses:0},4);
  assert.equal(low.paramedicChance,0);
  assert.equal(low.paramedicMax,0);
  assert.equal(low.paramedicCooldown,5);
  assert.equal(low.paramedicTasksPerUse,1);
  assert.equal(low.paramedicMaxUses,1);
});

test('ações de corpo online preservam bodyId para o host decidir reportar, limpar ou reviver sem duplicar', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:20,loadingMs:10});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
  const host=await connect(url,'Host','azul');all.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:2});
  const made=await onceMessage(host,m=>m.type==='room_state');const code=made.room.code;
  const guest=await connect(url,'Paramedico Online','verde');all.push(guest);
  send(guest,{type:'join_room',code});await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);await onceMessage(host,m=>m.type==='room_state'&&m.room.players.length===2);
  send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');
  for(const action of ['report','clean_body','revive_body']){
    const bodyId=`corpo-${action}`;send(guest,{type:'action',action,bodyId});
    const cmd=await onceMessage(host,m=>m.type==='host_command'&&m.command===action&&m.playerId===guest.id);
    assert.equal(cmd.bodyId,bodyId);
  }
});

test('Preguiçoso no servidor respeita chance, limite de jogadores, lentidão e quantidade de tarefas', () => {
  const high=cleanSettings({lazyChance:180,lazyMax:15,lazySlowdown:99,lazyTasks:9},6);
  assert.equal(high.lazyChance,100);
  assert.equal(high.lazyMax,6);
  assert.equal(high.lazySlowdown,20);
  assert.equal(high.lazyTasks,3);
  const low=cleanSettings({lazyChance:-5,lazyMax:-2,lazySlowdown:1,lazyTasks:0},4);
  assert.equal(low.lazyChance,0);
  assert.equal(low.lazyMax,0);
  assert.equal(low.lazySlowdown,5);
  assert.equal(low.lazyTasks,1);
});

test('uma conta autenticada não ocupa duas vagas multiplayer ao mesmo tempo', async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1'});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`;const all=[];
  t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});

  const pc=await connect(url,'Mesmo usuário','azul');all.push(pc);
  const celular=await connect(url,'Mesmo usuário','verde');all.push(celular);
  app.clients.get(pc.id).accountId='ContaTeste#0001';
  app.clients.get(celular.id).accountId='ContaTeste#0001';

  send(pc,{type:'create_room',name:'Mesmo usuário',color:'azul',size:4,bots:0,settings:{}});
  const created=await onceMessage(pc,m=>m.type==='room_state');
  send(celular,{type:'join_room',code:created.room.code,name:'Mesmo usuário',color:'verde'});
  const blocked=await onceMessage(celular,m=>m.type==='room_error');
  assert.match(blocked.message,/conta já está participando/i);
  assert.equal(rooms.get(created.room.code).players.length,1,'a mesma conta não pode ocupar uma segunda vaga');

  const guest=await connect(url,'Convidado','amarelo');all.push(guest);
  send(guest,{type:'join_room',code:created.room.code,name:'Convidado',color:'amarelo'});
  const joined=await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.some(p=>p.id===guest.id));
  assert.equal(joined.room.players.length,2,'jogadores sem conta continuam podendo entrar normalmente');
});

test('Esconde-Esconde isola descoberta, mantém configurações e bloqueia ações do Clássico',async t=>{
 const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:5,loadingMs:5});await new Promise(r=>app.server.once('listening',r));const url=`ws://127.0.0.1:${app.server.address().port}`,all=[];
 t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
 const host=await connect(url,'Host'),guest=await connect(url,'Guest','verde');all.push(host,guest);
 send(host,{type:'create_room',mode:'esconde-esconde',region:'north-america',language:'en',size:6,bots:2,settings:{hnsKillerVision:1800,hnsCrewVision:2500,hnsAlertDuration:3,hnsAlertInterval:9,hnsStartDuration:100,hnsFinalDuration:80,hnsCrewSpeed:999,hnsKillerSpeed:-1,hnsKillerFinalSpeed:999,hnsVentUses:99,hnsVentDuration:99}});
 const created=await onceMessage(host,m=>m.type==='room_state'),code=created.room.code;assert.equal(created.room.mode,'esconde-esconde');assert.equal(created.room.settings.hnsKillerVision,1200);assert.equal(created.room.settings.hnsCrewVision,900);assert.equal(created.room.settings.hnsAlertInterval,9);assert.equal(created.room.settings.hnsCrewSpeed,300);assert.equal(created.room.settings.hnsKillerSpeed,310);assert.equal(created.room.settings.hnsKillerFinalSpeed,500);assert.equal(created.room.settings.hnsVentUses,5);assert.equal(created.room.settings.hnsVentDuration,10);
 send(host,{type:'set_room_privacy',privacy:'public'});await onceMessage(host,m=>m.type==='room_state'&&m.room.privacy==='public');
 for(const [mode,expected] of [['classic',0],['esconde-esconde',1]]){send(guest,{type:'list_rooms',requestId:mode,mode,region:'north-america',language:'en'});const list=await onceMessage(guest,m=>m.type==='room_list'&&m.requestId===mode);assert.equal(list.rooms.length,expected);if(expected)assert.equal(list.rooms[0].mode,mode)}
 send(guest,{type:'join_room',code});await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');host.messages=[];
 send(guest,{type:'action',action:'sabotage',sabotage:'lights'});send(guest,{type:'action',action:'emergency'});send(guest,{type:'action',action:'vote',targetId:host.id});send(guest,{type:'action',action:'vent_enter',ventId:'test'});const allowed=await onceMessage(host,m=>m.type==='host_command');assert.equal(allowed.command,'vent_enter');assert.equal(host.messages.some(m=>m.type==='host_command'),false);
 const snapshot={seq:1,state:'role',hns:{killerId:host.id,phase:'preparing',remaining:10},chars:[{id:host.id,role:'imp',function:null,alive:true},{id:guest.id,role:'crew',function:null,alive:true}],cfg:{},tasks:[],bodies:[]};send(host,{type:'state_snapshot',snapshot});const received=await onceMessage(guest,m=>m.type==='snapshot');assert.equal(received.snapshot.chars.find(c=>c.id===host.id).role,'imp','o Assassino é público neste modo');assert.equal(received.snapshot.hns.remaining,10);
 send(host,{type:'state_snapshot',snapshot:{...snapshot,seq:2,state:'playing',hns:{...snapshot.hns,phase:'final'}}});await onceMessage(guest,m=>m.type==='snapshot'&&m.snapshot.seq===2);host.messages=[];send(guest,{type:'action',action:'task_complete',taskId:'late'});send(guest,{type:'input',x:0,y:0});const input=await onceMessage(host,m=>m.type==='host_command');assert.equal(input.command,'input','o servidor rejeita tarefas após o início do Esconderijo Final');
 send(host,{type:'game_end',winner:'crew',reason:'Final Hide',snapshot:{...snapshot,state:'over',over:true,winner:'crew'}});await onceMessage(host,m=>m.type==='room_state'&&m.room.status==='ended');send(host,{type:'rematch'});const rematch=await onceMessage(host,m=>m.type==='room_state'&&m.room.status==='lobby');assert.equal(rematch.room.code,code);assert.equal(rematch.room.mode,'esconde-esconde');assert.equal(rematch.room.settings.hnsFinalDuration,60);
});

 test('visão e velocidade respeitam faixas por equipe e usam passos de 5',()=>{
 const base=cleanSettings();assert.equal(base.speed,180);assert.equal(base.impVision,700);assert.equal(base.crewVision,520);
 const capped=cleanSettings({speed:999,impVision:9999,crewVision:1});assert.equal(capped.speed,280);assert.equal(capped.impVision,1200);assert.equal(capped.crewVision,260);
 const stepped=cleanSettings({speed:183,impVision:707,crewVision:518,hnsCrewSpeed:183,hnsKillerSpeed:333,hnsKillerFinalSpeed:427,hnsKillerVision:813,hnsCrewVision:1113});for(const key of ['speed','impVision','crewVision','hnsCrewSpeed','hnsKillerSpeed','hnsKillerFinalSpeed','hnsKillerVision','hnsCrewVision'])assert.equal(stepped[key]%5,0,key);
 assert.ok(stepped.hnsKillerFinalSpeed>stepped.hnsKillerSpeed&&stepped.hnsKillerSpeed>stepped.hnsCrewSpeed);
 });

test('filtro de mapa combina com região, idioma e modo e valida entrada pública',async t=>{
 const app=createGameServer({port:0,host:'127.0.0.1'});await new Promise(r=>app.server.once('listening',r));const url=`ws://127.0.0.1:${app.server.address().port}`,host=await connect(url,'Host'),guest=await connect(url,'Guest');t.after(async()=>{await closeClient(host);await closeClient(guest);await new Promise(r=>app.server.close(r));rooms.clear()});
 send(host,{type:'create_room',mode:'classic',region:'europe',language:'en',size:8,bots:2,settings:{mapId:'kryos'}});const made=await onceMessage(host,m=>m.type==='room_state'),code=made.room.code;assert.equal(made.room.settings.mapId,'kryos');send(host,{type:'set_room_privacy',privacy:'public'});await onceMessage(host,m=>m.type==='room_state'&&m.room.privacy==='public');
 for(const [mapId,region,language,mode,n]of [['all','europe','en','classic',1],['kryos','europe','en','classic',1],['nave','europe','en','classic',0],['nexus','europe','en','classic',0],['kryos','asia','en','classic',0],['kryos','europe','ja','classic',0],['kryos','europe','en','batata-quente',0]]){const requestId=[mapId,region,language,mode].join('-');send(guest,{type:'list_rooms',requestId,mapId,region,language,mode});const list=await onceMessage(guest,m=>m.type==='room_list'&&m.requestId===requestId);assert.equal(list.rooms.length,n);if(n)assert.equal(list.rooms[0].mapId,'kryos')}
 send(guest,{type:'room_info',code,publicEntry:true,mapId:'nave',region:'europe',language:'en',mode:'classic'});await onceMessage(guest,m=>m.type==='room_error');send(guest,{type:'join_room',code,publicEntry:true,mapId:'kryos',region:'europe',language:'en',mode:'classic'});const joined=await onceMessage(guest,m=>m.type==='room_state'&&m.room.players.length===2);assert.equal(joined.room.settings.mapId,'kryos');
});

test('Batata Quente: servidor calcula vencedores individuais e informa também o host',async t=>{
 const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:5,loadingMs:5});await new Promise(r=>app.server.once('listening',r));const url=`ws://127.0.0.1:${app.server.address().port}`,all=[];
 t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
 for(const cause of ['time','tasks','survivor','allDead']){
  const host=await connect(url,'Host'),guest=await connect(url,'Guest');all.push(host,guest);
  send(host,{type:'create_room',mode:'batata-quente',size:4,bots:2,settings:{hpType:cause==='tasks'?1:0,hpExplosion:10,hpPassCooldown:15}});const created=await onceMessage(host,m=>m.type==='room_state');assert.equal(created.room.settings.hpPassCooldown,9);
  send(guest,{type:'join_room',code:created.room.code,name:'Guest'});await onceMessage(host,m=>m.type==='room_state'&&m.room.players.length===2);send(host,{type:'start_game'});const started=await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');
  const chars=[{id:host.id,role:'crew',alive:cause!=='survivor'&&cause!=='allDead'},{id:guest.id,role:'crew',alive:cause!=='allDead'},...started.room.botRoster.map((c,i)=>({id:c.id,isBot:true,role:'crew',alive:i===0&&cause!=='survivor'&&cause!=='allDead'}))];
  const tasks=chars.map(c=>({owner:c.id,fake:false,steps:[{done:true}]}));
  // Client-proposed ids and team are intentionally wrong; server must replace both.
  send(host,{type:'game_end',winner:'imp',snapshot:{seq:3,state:'playing',chars,tasks,hp:{holderId:guest.id,matchRemaining:cause==='time'?0:50,winnerIds:[guest.id,'forged']}}});
  const result=await onceMessage(host,m=>m.type==='game_end'),remote=await onceMessage(guest,m=>m.type==='game_end');
  const expected=cause==='allDead'?[]:cause==='survivor'?[guest.id]:[host.id,started.room.botRoster[0].id];
  assert.deepEqual(result.snapshot.hp.winnerIds,expected);assert.deepEqual(remote.snapshot.hp.winnerIds,expected);assert.equal(result.snapshot.hp.endCause,cause);assert.equal(result.snapshot.over,true);assert.equal(result.snapshot.state,'over');assert.equal(result.winner,cause==='allDead'?'imp':'crew');
  await closeClient(guest);await closeClient(host);
 }
});

test('servidor serializa sabotagens e portas, respeita recargas e valida cada reparo manual',async t=>{
 const fs=require('node:fs'),vm=require('node:vm'),rules=require('../assets/sabotage-rules'),html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8'),a=html.indexOf('const MAP_LIBRARY='),b=html.indexOf('\n};\nfunction loadMapSelection',a)+3,maps=vm.runInNewContext(html.slice(a,b)+';MAP_LIBRARY');
 const app=createGameServer({port:0,host:'127.0.0.1',countdownMs:5,loadingMs:5,lobbySweepMs:100});await new Promise(r=>app.server.once('listening',r));const url=`ws://127.0.0.1:${app.server.address().port}`,all=[];
 t.after(async()=>{for(const c of all)await closeClient(c);await new Promise(r=>app.server.close(r));rooms.clear()});
 for(const mapId of ['nave','nexus','kryos']){
  const host=await connect(url,'Host'),guest=await connect(url,'Guest');all.push(host,guest);send(host,{type:'create_room',mode:'classic',size:6,bots:4,settings:{mapId}});const made=await onceMessage(host,m=>m.type==='room_state');send(guest,{type:'join_room',code:made.room.code});await onceMessage(host,m=>m.type==='room_state'&&m.room.players.length===2);send(host,{type:'start_game'});await onceMessage(host,m=>m.type==='game_start');await onceMessage(guest,m=>m.type==='game_start');const room=rooms.get(made.room.code),cat=rules.catalog(maps[mapId]),first=cat.groups[0],second=cat.groups.find(g=>!g.doorIds.some(id=>first.doorIds.includes(id))),third=cat.groups.find(g=>g!==first&&g!==second);
  assert.ok(first&&second);if(mapId==='kryos')assert.ok(!cat.groups.some(g=>g.id==='ship'));
  const snap={seq:1,state:'playing',chars:[{id:host.id,alive:true,role:'imp',function:null,x:-200,y:-200},{id:guest.id,alive:true,role:'imp',function:null,x:-200,y:-200},...room.botRoster.slice(0,room.bots).map(bot=>({...bot,alive:true,role:'crew',function:null,x:-200,y:-200}))],sab:{lights:0,reactor:0,comms:0,oxygen:0,doors:0,cd:0},doors:cat.doors.map(d=>!!d.decon),tasks:[],bodies:[]};
  room.assignedRoles=Object.fromEntries(snap.chars.map(ch=>[ch.id,{role:ch.role,function:ch.function}]));
  send(host,{type:'state_snapshot',snapshot:snap});await onceMessage(guest,m=>m.type==='snapshot');
  send(host,{type:'sabotage_request',sabotage:'doors',roomId:first.id});send(guest,{type:'sabotage_request',sabotage:'reactor'});send(guest,{type:'sabotage_request',sabotage:'doors',roomId:second.id});await onceMessage(guest,m=>m.type==='door_state'&&Object.values(m.control.locks).some(l=>l.roomId===second.id));
  const state=room.doorControl;assert.equal(state.main,null,'a primeira porta bloqueia imediatamente a sabotagem concorrente');assert.ok(first.doorIds.every(id=>state.locks[id]));assert.ok(second.doorIds.every(id=>state.locks[id]));
  if(mapId!=='kryos'){
   for(const l of Object.values(state.locks))l.until=Date.now()-1;await onceMessage(guest,m=>m.type==='door_state'&&!Object.keys(m.control.locks).length);assert.ok(state.cooldowns[first.id]>Date.now());send(host,{type:'sabotage_request',sabotage:'doors',roomId:first.id});send(guest,{type:'sabotage_request',sabotage:'reactor'});await onceMessage(host,m=>m.type==='sabotage_commit');assert.equal(Object.keys(state.locks).length,0,'a sala em recarga não pode ser trancada');
   if(third)send(host,{type:'sabotage_request',sabotage:'doors',roomId:third.id});send(host,{type:'sabotage_ack',sabotage:'reactor',success:false});await onceMessage(guest,m=>m.type==='door_state'&&!m.control.main);assert.equal(Object.keys(state.locks).length,0,'a reserva da sabotagem bloqueia novas portas');
  }else{
   const before=Object.keys(state.locks).length;rules.expire(state,Date.now()+10001);assert.equal(Object.keys(state.locks).length,before,'Kryos não abre automaticamente');const id=first.doorIds[0],door=cat.doors.find(d=>d.id===id);snap.seq++;snap.chars[1].x=door.x*48-20;snap.chars[1].y=(door.y+door.h/2)*48-6;send(host,{type:'state_snapshot',snapshot:snap});await onceMessage(guest,m=>m.type==='snapshot'&&m.snapshot.seq===snap.seq);
   send(guest,{type:'door_repair_begin',doorId:id});const grant=await onceMessage(guest,m=>m.type==='door_repair_ready');room.doorRepairs.get(guest.id).at-=2000;send(guest,{type:'door_repair_finish',doorId:id,nonce:grant.nonce,values:grant.target.map(v=>1-v)});send(guest,{type:'input',x:0,y:0});await onceMessage(host,m=>m.type==='host_command'&&m.command==='input');assert.ok(state.locks[id],'interruptores errados não abrem a porta');
   send(guest,{type:'door_repair_finish',doorId:id,nonce:grant.nonce,values:grant.target});await onceMessage(host,m=>m.type==='door_state'&&!m.control.locks[id]);assert.equal(Object.keys(state.locks).length,before-1,'o reparo abre apenas uma porta');send(guest,{type:'sabotage_request',sabotage:'oxygen'});send(guest,{type:'input',x:0,y:0});await onceMessage(host,m=>m.type==='host_command'&&m.command==='input');assert.equal(state.main,null,'outras portas manuais ainda bloqueiam Oxigênio');
  }
  await closeClient(guest);await closeClient(host);
 }
});
