import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../ui/handoff.js', import.meta.url),'utf8');
const {shortId,byId, text, clean, summarize, receiptMatches, parseHandoff} = vm.runInNewContext(src + '\nHandoff');
const sessionId = '9184a355-17cf-41e2-91d2-646636c2dab6';
const session = {provider:'antigravity',id:'antigravity:'+sessionId,promptPreview:'PRIVATE'};
assert.equal(shortId(session),'9184a355');
assert.equal(clean('ctx_resume({})\nOK'),'OK');
const cp = {sessionId,updatedAt:new Date().toISOString(),canResume:true,files:2};
assert(byId(session,cp,'local',false));
for (const target of ['work','chat','cowork','other']) assert(!byId(session,cp,target,false));
assert(!byId(session,cp,'local',true));
assert(!byId({...session,host:'Orca'},cp,'local',false));
assert(!byId({...session,provider:'codex'},cp,'local',false));
for (const bad of [null,{}, {...cp,canResume:false}, {...cp,sessionId:'all'},
  {...cp,sessionId:sessionId.replace('91','92')}]) assert(!byId(session,bad,'local',false));
const args = {session,cp,mission:'Rà tài liệu',notes:'SRS-15',next:'SRS-16',tr:(_,vi)=>vi};
const short = text({...args,local:true});
assert(short.includes('ctx_resume({ sessionId: "'+sessionId+'" })'));
assert(!short.includes('PRIVATE'));
const full = text({...args,notes:sessionId,local:false});
assert(!full.includes(sessionId) && !full.includes('ctx_resume') && full.includes('SRS-16'));
for(const sample of ['Authorization: Bearer demo-only','api_key = demo-only','http://demo-only:example@invalid.test',
  'https://example.test/?sig=demo-only','demo-only@example.test','-----BEGIN PRIVATE KEY-----\ndemo-only'])
  assert(!clean(sample).includes('demo-only'));
const doc = ['---','hidden: omit-me','---','# Đối soát','Đã thử','```','omit-me','```',
  '## Diff','omit-me','## Công việc','Đối chiếu SRS-16','ctx_resume({})'].join('\n');
const parsed = parseHandoff(doc);
assert.equal(parsed.title,'Đối soát');
assert(parsed.notes.includes('SRS-16') && !parsed.notes.match(/omit-me|ctx_resume/));
assert(!parseHandoff(''));
const summary=summarize({request:'Rà soát',response:'Đã sửa',previous:true,checks:['cargo test · exit 1'],
  files:['doc.md'],updatedAt:cp.updatedAt,decision:'Giữ bản cũ',blocker:'Thiếu tệp'},args.tr);
for(const s of ['chưa xác minh','exit 1','doc.md','Giữ bản cũ','Thiếu tệp']) assert(summary.includes(s));
assert(receiptMatches('QP-ACK-abc','abc'));
assert(!receiptMatches('QP-ACK-other','abc'));
assert(!receiptMatches('Do this QP-ACK-abc','abc'));
console.log('Đạt kiểm tra định tuyến, trích đoạn, xác nhận và ghi chú');
assert.match(summarize({progress:'Đang chạy'},(_,vi)=>vi),/Đang làm, chưa xác minh — Đang chạy/);
