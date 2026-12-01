/* Door rules shared by the authoritative server and offline matches. Geometry stays in MAP_LIBRARY. */
'use strict';
(function(root,factory){const rules=factory();if(typeof module==='object'&&module.exports)module.exports=rules;else root.NZSabotageRules=rules})(globalThis,()=>{
 const MAIN=['reactor','oxygen','lights','comms'],overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
 function rectDistance(r,x,y){const dx=Math.max(r.x-x,0,x-(r.x+r.w)),dy=Math.max(r.y-y,0,y-(r.y+r.h));return Math.hypot(dx,dy)}
 function gateAtRoomExit(door,room){
  const d={...door,id:door.id+'__'+room.id,sourceId:door.id,roomId:room.id};
  const cx=door.x+door.w/2,cy=door.y+door.h/2;
  if(door.w<=door.h){
   const left=Math.abs(cx-room.x),right=Math.abs(cx-(room.x+room.w));
   d.x=left<=right?room.x:room.x+room.w-1;
   d.w=1;d.h=Math.min(door.h,room.h);
   d.y=Math.max(room.y,Math.min(room.y+room.h-d.h,Math.round(cy-d.h/2)));
  }else{
   const top=Math.abs(cy-room.y),bottom=Math.abs(cy-(room.y+room.h));
   d.y=top<=bottom?room.y:room.y+room.h-1;
   d.h=1;d.w=Math.min(door.w,room.w);
   d.x=Math.max(room.x,Math.min(room.x+room.w-d.w,Math.round(cx-d.w/2)));
  }
  return d;
 }
 function catalog(map){
  const rooms=map.rooms.filter(r=>!r.hall),ship=rooms.find(r=>r.id==='ship'),groups=rooms.filter(r=>!(map.id==='kryos'&&r.id==='ship')).map(r=>({id:r.id,name:r.name,doorIds:[]})),expanded=[];
  const preserved=map.id==='kryos'?map.doors.filter(d=>!d.decon&&(ship?.openings||[]).some(o=>overlap(o,d))).map(d=>({...d})):[];
  const list=map.doors.filter(d=>!d.decon&&!preserved.some(p=>p.id===d.id));
  for(const d of list){
   let rs=map.id==='nave'?groups.filter(g=>d.id.split('_').slice(1).includes(g.id)):groups.filter(g=>(rooms.find(r=>r.id===g.id).openings||[]).some(o=>overlap(o,d)));
   if(!rs.length&&map.id!=='kryos'){
    const ranked=groups.map(g=>({g,d:rectDistance(rooms.find(r=>r.id===g.id),d.x+d.w/2,d.y+d.h/2)})).sort((a,b)=>a.d-b.d);
    rs=ranked.filter(x=>x.d<=ranked[0].d+2).slice(0,2).map(x=>x.g);
   }
   if(map.id==='kryos'){
    // Kryos gates are independent outdoor/manual passages rather than room-door pairs.
    const ranked=rs.map(g=>({g,d:rectDistance(rooms.find(r=>r.id===g.id),d.x+d.w/2,d.y+d.h/2)})).sort((a,b)=>a.d-b.d);
    rs=ranked.length?[ranked[0].g]:[];
    if(rs.length){const gate={...d,roomId:rs[0].id};expanded.push(gate);rs[0].doorIds.push(gate.id)}
    continue;
   }
   // One physical gate per room exit. A shared corridor therefore remains open
   // between two independently controlled gates on opposite room boundaries.
   for(const g of rs){const room=rooms.find(r=>r.id===g.id);if(!room)continue;const gate=gateAtRoomExit(d,room);expanded.push(gate);g.doorIds.push(gate.id)}
  }
  return{doors:[...expanded,...preserved,...map.doors.filter(d=>d.decon).map(d=>({...d}))],groups:groups.filter(g=>g.doorIds.length)};
 }
 function create(mapId){return{mapId,revision:0,locks:{},cooldowns:{},doorCooldowns:{},main:null,cooldownUntil:0}}
 function expire(state,now){let changed=false;const owners=new Set();for(const [id,l]of Object.entries(state.locks)){if(l.until&&now>=l.until){const roomIds=Array.isArray(l.roomIds)&&l.roomIds.length?l.roomIds:[l.roomId];for(const roomId of roomIds)if(roomId)owners.add(roomId);(state.doorCooldowns||(state.doorCooldowns={}))[id]=now+10000;delete state.locks[id];changed=true}}
  for(const id of owners)if(!Object.values(state.locks).some(l=>(Array.isArray(l.roomIds)&&l.roomIds.length?l.roomIds:[l.roomId]).includes(id)))state.cooldowns[id]=now+10000;
  if(changed)state.revision++;return changed;
 }
 function lock(state,cat,roomId,doorId,now,blockedIds=[]){expire(state,now);const group=cat.groups.find(g=>g.id===roomId);if(!group||state.main||state.cooldowns[roomId]>now||(doorId&&!group.doorIds.includes(doorId)))return false;
  const ids=(doorId?[doorId]:group.doorIds).filter(id=>!blockedIds.includes(id));if(!ids.length)return false;const until=state.mapId==='kryos'?0:now+10000;let changed=false;
  for(const id of ids){const existing=state.locks[id];if(existing){if(!Array.isArray(existing.roomIds))existing.roomIds=[existing.roomId].filter(Boolean);if(!existing.roomIds.includes(roomId))existing.roomIds.push(roomId);if(until===0)existing.until=0;else existing.until=Math.max(Number(existing.until)||0,until);changed=true;continue}
   if(state.doorCooldowns?.[id]>now)continue;state.locks[id]={roomId,roomIds:[roomId],until};changed=true;
  }
  if(!changed)return false;state.revision++;return true;
 }
 function lockAll(state,cat,now,blockedIds=[]){let changed=false;for(const group of cat.groups)if(lock(state,cat,group.id,null,now,blockedIds))changed=true;return changed}
 function open(state,id,now){const l=state.locks[id];if(!l)return false;const owners=Array.isArray(l.roomIds)&&l.roomIds.length?l.roomIds:[l.roomId].filter(Boolean);delete state.locks[id];(state.doorCooldowns||(state.doorCooldowns={}))[id]=now+10000;for(const roomId of owners)if(roomId&&!Object.values(state.locks).some(o=>(Array.isArray(o.roomIds)&&o.roomIds.length?o.roomIds:[o.roomId]).includes(roomId)))state.cooldowns[roomId]=now+10000;state.revision++;return true}
 function reserve(state,type,now,cd=0){expire(state,now);if(!MAIN.includes(type)||(type==='oxygen'&&state.mapId!=='kryos')||state.main||Object.keys(state.locks).length||cd>0||state.cooldownUntil>now)return false;state.main={type,pending:true,at:now};state.revision++;return true}
 function sync(state,sab,now,cooldown){if(!sab)return false;let changed=false;const active=state.main;
  for(const key of MAIN)if(key!==active?.type)sab[key]=0;
  if(active&&sab[active.type]>0){if(active.pending){active.pending=false;state.revision++;changed=true}}
  else if(active&&!active.pending){state.main=null;state.cooldownUntil=now+cooldown*1000;state.revision++;changed=true}
  return changed;
 }
 function nearby(ch,d,range){if(!ch||!d||!ch.alive||ch.vent||ch.controlledBy)return false;const x=ch.x,y=ch.y+6;return Math.hypot(Math.max(d.x*48-x,0,x-(d.x+d.w)*48),Math.max(d.y*48-y,0,y-(d.y+d.h)*48))<=range}
 return{MAIN,catalog,create,expire,lock,lockAll,open,reserve,sync,nearby};
});
