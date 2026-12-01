'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');

test('camadas estáticas do mapa são reutilizadas por mapa e têm cache limitado',()=>{
 let builds=0;const context={ACTIVE_MAP_ID:'nave',STATIC:{id:'nave'},MM_STATIC:{id:'nave'},ROOM_STATIC:new Map([['nave',{}]]),buildStatic(){builds++;context.STATIC={id:context.ACTIVE_MAP_ID};context.MM_STATIC={id:context.ACTIVE_MAP_ID};context.ROOM_STATIC=new Map([[context.ACTIVE_MAP_ID,{}]])}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../assets/map-render-cache.js'),'utf8'),context);
 const nave=context.STATIC;context.buildStatic();assert.equal(builds,0);assert.equal(context.STATIC,nave);
 context.ACTIVE_MAP_ID='nexus';context.buildStatic();assert.equal(builds,1);const nexus=context.STATIC;
 context.ACTIVE_MAP_ID='nave';context.buildStatic();assert.equal(builds,1);assert.equal(context.STATIC,nave);
 context.ACTIVE_MAP_ID='kryos';context.buildStatic();assert.equal(builds,2);
 context.ACTIVE_MAP_ID='nexus';context.buildStatic();assert.equal(builds,3,'o cache mantém no máximo duas camadas completas de mapa');assert.notEqual(context.STATIC,nexus);
});
