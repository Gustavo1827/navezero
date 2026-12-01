/* Several independent passages may share one visible hatch. A first move selects one circuit. */
'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NZVentRules=api})(globalThis,()=>{
 const physical=v=>v?.physicalId||v?.id;
 function routes(vents,links,id,fresh=false){const from=vents.find(v=>v.id===id);if(!from)return[];const origins=fresh?vents.filter(v=>physical(v)===physical(from)).map(v=>v.id):[id],out=[];for(const origin of origins)for(const[a,b]of links){const to=a===origin?b:b===origin?a:null;if(to&&!out.includes(to))out.push(to)}return out}
 const allowed=(vents,links,ch,to)=>!!ch?.vent&&routes(vents,links,ch.vent,ch.ventFresh===true).includes(to);
 return{physical,routes,allowed};
});
