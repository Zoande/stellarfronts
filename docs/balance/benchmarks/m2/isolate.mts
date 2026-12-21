import {readRecovery} from '../../../../server/balance/experiment.ts';
import {decisionAt,nextStep} from '../../../../server/balance/schedule.ts';
import {createHeadlessGame} from '../../../../server/game/headless-game.ts';
const r=readRecovery(process.argv[2]); const ex=r.experiment,epoch=1700000000000;
const g=createHeadlessGame({checkpoint:r.checkpoint,stepMs:86400000,enableActiveAi:true,activeFactionIds:r.stats.seats.map(s=>s.id),
 laboratory:{resume:true,profile:ex.profile,orderLimit:(id,now)=>decisionAt(r.stats.seats[id].activity,now-epoch)?.commands??0},
 onAiAction:({factionId,action,outcome})=>{if(action.type!=='marketTrade') console.log('order',factionId,action.type,outcome.ok)}});
const state=g.diagnosticState(),start=g.now()-epoch,stop=start+86400000;
console.log(ex, r.digest===g.digest(),g.digest());
const cursorLimit=(n) => n < (ex.seed === 11 ? 22770 : 9000)*24000;
while(g.now()-epoch<stop && cursorLimit(g.now()-epoch)) {
 const cursor=g.now()-epoch,{ms,reason}=nextStep(state,ex.profile,cursor,stop,r.stats.seats.map(s=>s.activity));
 console.log('step',cursor/24000,ms/24000,reason,'wars',state.diplomacy.wars.length,'fleets',state.fleets.length,'targets',state.fleets.filter(f=>f.currentTargetId||f.battleSnapshot).length);
 const t=performance.now();g.step(ms);const dt=performance.now()-t;
 if(dt>200) console.log('slow',Math.round(dt),JSON.stringify(state.fleets.map(f=>[f.id,f.currentStarId,f.phase,f.combatStatus,f.orderType,!!f.battleSnapshot,!!f.retreatState,f.shipIds.length])));
}
console.log('end',g.digest(),g.now()-epoch);
