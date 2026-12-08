"""Đối chiếu độc lập bằng thư viện chuẩn; chỉ xuất tổng hợp, không xuất hội thoại."""
import pathlib,json,datetime,collections,subprocess,tempfile,sys,time
snapshot=tempfile.TemporaryDirectory(prefix='report-slice-')
home=pathlib.Path(snapshot.name)
# Chụp các trường tính toán trước, tránh nguồn đang append giữa hai phép tính.
live=pathlib.Path.home()
for relative,pattern,provider in [('.codex/sessions','*.jsonl','codex'),('.codex/archived_sessions','*.jsonl','codex'),('.claude/projects','*.jsonl','claude'),('.gemini/antigravity/brain','transcript.jsonl','anti')]:
 for source in (live/relative).rglob(pattern):
    target=home/relative/source.relative_to(live/relative);target.parent.mkdir(parents=True,exist_ok=True)
    with source.open(errors='replace') as src,target.open('w') as dst:
     for line in src:
      if not line.endswith('\n'):continue
      try:v=json.loads(line)
      except ValueError:continue
      record=None
      if provider=='codex':
       if v.get('type')=='session_meta':record={'type':'session_meta','payload':{'id':v.get('payload',{}).get('id')}}
       elif v.get('type')=='event_msg' and v.get('payload',{}).get('type')=='token_count':record={'type':'event_msg','timestamp':v.get('timestamp'),'payload':{'type':'token_count','info':{'total_token_usage':(v['payload'].get('info') or {}).get('total_token_usage')}}}
      elif provider=='claude' and v.get('type')=='assistant':
       m=v.get('message') or {};record={'type':'assistant','timestamp':v.get('timestamp'),'message':{'id':m.get('id'),'usage':m.get('usage')}}
      elif provider=='anti' and v.get('type')=='PLANNER_RESPONSE':record={k:v.get(k) for k in ['type','step_index','created_at','input_tokens','output_tokens','cache_read_tokens']}
      if record:dst.write(json.dumps(record)+'\n')
zone=datetime.timezone(datetime.timedelta(hours=7))
start=datetime.date(2026,12,7); end=start
codex=[]; claude={}; anti={}
def lines(p):
    with p.open(errors='replace') as f:
        for line in f:
            if not line.endswith('\n'):continue
            try: yield json.loads(line)
            except (ValueError,TypeError):continue
def day(at):
    return datetime.datetime.fromisoformat(at.replace('Z','+00:00')).astimezone(zone).date()
for sub in ['sessions','archived_sessions']:
 for p in (home/'.codex'/sub).rglob('*.jsonl'):
    session=None
    for v in lines(p):
        if v.get('type')=='session_meta':session=v.get('payload',{}).get('id')
        payload=v.get('payload',{}); u=(payload.get('info') or {}).get('total_token_usage')
        if v.get('type')=='event_msg' and payload.get('type')=='token_count' and u and session:
            try:
                t=tuple(u.get(k,0) for k in ['input_tokens','output_tokens','cached_input_tokens','cache_write_input_tokens'])
                at=v['timestamp'];day(at)
                if all(type(n)==int and n>=0 for n in t):codex.append((at,session,t))
            except (KeyError,ValueError):pass
for p in (home/'.claude/projects').rglob('*.jsonl'):
 for v in lines(p):
    m=v.get('message') or {};u=m.get('usage')
    if v.get('type')!='assistant' or not isinstance(u,dict) or not m.get('id'):continue
    keys=['input_tokens','output_tokens','cache_read_input_tokens','cache_creation_input_tokens']
    if not any(k in u for k in keys):continue
    t=[u.get(k,0) for k in keys]
    if not all(type(n)==int and n>=0 for n in t):continue
    try:at=v['timestamp'];day(at)
    except (KeyError,ValueError):continue
    old=claude.get(m['id'])
    claude[m['id']]=(min(at,old[0]) if old else at,[max(a,b) for a,b in zip(t,old[1])] if old else t)
for p in (home/'.gemini/antigravity/brain').rglob('transcript.jsonl'):
 for v in lines(p):
    if v.get('type')!='PLANNER_RESPONSE':continue
    try:
        t=[v[k] for k in ['input_tokens','output_tokens','cache_read_tokens']]
        at=v['created_at'];day(at)
        if not all(type(n)==int and n>=0 for n in t):continue
        key=(str(p.parent),v['step_index']);old=anti.get(key)
        anti[key]=(min(at,old[0]) if old else at,[max(a,b) for a,b in zip(t,old[1])] if old else t)
    except (KeyError,ValueError):continue
totals={'codex':0,'claude':0,'antigravity':0};counts=dict.fromkeys(totals,0)
previous={};seen=set()
for at,session,t in sorted(codex,key=lambda e:datetime.datetime.fromisoformat(e[0].replace('Z','+00:00'))):
    key=(session,at,t)
    if key in seen:continue
    seen.add(key);prev=previous.get(session,(0,0,0,0))
    delta=t if any(a<b for a,b in zip(t,prev)) else tuple(a-b for a,b in zip(t,prev))
    previous[session]=t
    if start<=day(at)<=end:totals['codex']+=delta[0]+delta[1];counts['codex']+=1
for provider,records in [('claude',claude),('antigravity',anti)]:
 for at,t in records.values():
    if start<=day(at)<=end:totals[provider]+=sum(t);counts[provider]+=1
with tempfile.TemporaryDirectory(prefix='report-verify-') as tmp:
    report=json.loads(subprocess.check_output([sys.argv[1],'report','--from',str(start),'--to',str(end),'--offset','420','--codex-root',str(home/'.codex'),'--claude-root',str(home/'.claude/projects'),'--anti-root',str(home/'.gemini/antigravity/brain'),'--cache',tmp+'/cache/index.json']))
    actual={p['provider']:p['tokens']['total'] if p['tokens'] else 0 for p in report['providers']}
    actual_counts={p['provider']:p['events'] for p in report['providers']}
    assert actual==totals,(actual,totals)
    assert actual_counts==counts,(actual_counts,counts)
    print(json.dumps({'from':str(start),'to':str(end),'offset':420,'totals':totals,'events':counts,'independentMatch':True},ensure_ascii=False))
