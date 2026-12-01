/* The existing server sabotage timestamp drives every client; no per-beat network traffic. */
'use strict';
const CRITICAL_ALERT=(()=>{
 let lastBeat=null,lastInit=0;const voices=new Set();
 function active(){if(G.hns||G.hp||G.over||G.ending||!['playing','task','tool','meeting'].includes(G.state))return null;const main=SABOTAGE.control().main;return main&&Number.isFinite(Number(main.at))&&['reactor','oxygen'].includes(main.type)&&(G.sab?.[main.type]||0)>0?main:null}
 function stop(){for(const v of voices){try{v.g.gain.cancelScheduledValues(Snd.ctx.currentTime);v.g.gain.setValueAtTime(0,Snd.ctx.currentTime);v.o.stop()}catch{}try{v.g.disconnect()}catch{}}voices.clear()}
 function alarm(){if(!Snd.on||Snd.volume<=0)return;if(!Snd.ctx){if(Date.now()-lastInit>1000){lastInit=Date.now();Snd.init()}return}if(Snd.ctx.state!=='running')return;
  stop();const c=Snd.ctx,t=c.currentTime,o=c.createOscillator(),g=c.createGain(),voice={o,g};o.type='triangle';o.frequency.setValueAtTime(620,t);o.frequency.linearRampToValueAtTime(940,t+.18);o.frequency.linearRampToValueAtTime(620,t+.38);g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(.07,t+.018);g.gain.setValueAtTime(.07,t+.33);g.gain.exponentialRampToValueAtTime(.0001,t+.42);o.connect(g).connect(Snd.output());voices.add(voice);o.onended=()=>{voices.delete(voice);try{o.disconnect();g.disconnect()}catch{}};o.start(t);o.stop(t+.44);
 }
 function tick(){const s=active();if(!s){lastBeat=null;stop();return}const age=Math.max(0,SABOTAGE.now()-s.at),beat=s.type+'|'+s.at+'|'+Math.floor(age/1000);if(!Snd.on||Snd.volume<=0){stop();return}if(beat!==lastBeat&&age%1000<600&&Snd.ctx?.state==='running'){lastBeat=beat;alarm()}else if(!Snd.ctx)alarm()}
 function alpha(){const s=active();if(!s)return 0;const phase=(Math.max(0,SABOTAGE.now()-s.at)%1000)/1000;return .23*Math.max(0,1-phase/.42)}
 const oldUpdate=update;update=function(...a){const r=oldUpdate(...a);tick();return r};
 const oldDraw=drawWorld;drawWorld=function(c,...a){const r=oldDraw(c,...a),opacity=alpha();if(opacity>0){c.save();c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.fillStyle='rgba(235,24,39,'+opacity+')';c.fillRect(0,0,c.canvas.width,c.canvas.height);c.restore()}return r};
 const oldResolve=resolveSab;resolveSab=function(...a){const r=oldResolve(...a);if(!active())stop();return r};
 const oldHandle=netHandleMessage;netHandleMessage=function(...a){const r=oldHandle(...a);if(!active())stop();return r};
 return{alpha};
})();
