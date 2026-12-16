import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context = vm.createContext({alertText:en=>en});
for(const file of ['insights','pulse']) vm.runInContext(readFileSync(new URL('../ui/'+file+'.js',import.meta.url),'utf8'),context);
const now = Date.now(), at = new Date(now).toISOString();
const p = {providerLabel:'PRIVATE',windows:['session','weekly'].map(id=>({
  id,percentRemaining:12,resetsAt:new Date(now+3600000).toISOString()
})),activity:{title:'PRIVATE',tempMetrics:{quotaTrends:{session:{
  samples:[[Math.floor(now/1000),12]],depletesAt:Math.floor(now/1000)+600
}}}}};
const read = (v,updated=at) => ({...context.pulseReading(v,updated,60,now),id:'codex'});
const data = read(p);
assert.ok(data.fresh);
assert.ok(context.pulseExport([data],true)[0].windows[0].estimatedDepletionAt);
assert.ok(!JSON.stringify(context.pulseExport([data],false)).match(/PRIVATE|estimatedDepletionAt/));
for(const v of [{error:'PRIVATE'},{stale:true},{windows:[]},{quotaSampledAt:'bad'},
  {windows:[p.windows[0],{...p.windows[1],resetsAt:at}]},
  {windows:[p.windows[0],{...p.windows[1],percentRemaining:null}]}]) {
  assert.equal(context.pulseExport([data,read({...p,...v})],true),null);
}
assert.ok(!read(p,new Date(now-181000).toISOString()).fresh);
assert.ok(!read(p,new Date(now+1000).toISOString()).fresh);
assert.equal(read({...p,windows:p.windows.map(w=>({...w,percentRemaining:0,resetsAt:null}))}).limits[0].rem,0);
console.log('Đạt kiểm tra tuổi dữ liệu, dự báo, giới hạn và nội dung chia sẻ');
for(const [language,usageDisplay,expected] of [['en','left','12% left'],['en','used','88% used'],['vi','left','12% còn'],['vi','used','88% đã dùng']]){
 assert.equal(context.quotaLabel(12,{language,usageDisplay}),expected);
 assert.equal(context.pulseExport([data],false)[0].windows[0].percentRemaining,12);
}
