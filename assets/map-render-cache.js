/* Reuse immutable canvas layers between rounds; world collision and runtime state stay live. */
'use strict';
(()=>{
 const cache=new Map();
 const remember=id=>{if(STATIC&&MM_STATIC)cache.set(id,{staticLayer:STATIC,roomLayers:ROOM_STATIC,minimap:MM_STATIC})};
 remember(ACTIVE_MAP_ID);
 const build=buildStatic;
 buildStatic=function(){
  const id=ACTIVE_MAP_ID,cached=cache.get(id);
  if(cached){cache.delete(id);cache.set(id,cached);STATIC=cached.staticLayer;ROOM_STATIC=cached.roomLayers;MM_STATIC=cached.minimap;return}
  build();remember(id);
  while(cache.size>2)cache.delete(cache.keys().next().value);
 };
})();
