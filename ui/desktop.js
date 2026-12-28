'use strict';
const Desktop = (()=>{
  const $=id=>document.getElementById(id),tr=alertText,invoke=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args);
  const themes=[['obsidian','Graphite Apricot','#111318','#ffb374','#f7f8fa','#944000'],['warm','Apricot Warm','#191617','#ffaf73','#fff8f0','#9a4106'],['blue','Graphite Blue','#111318','#65caff','#f7f8fa','#00639b']];
  function theme(){
    const light=settings.appearance==='light'||settings.theme==='paper'||(settings.appearance==='system'&&matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme=settings.theme==='paper'?'obsidian':settings.theme;
    document.documentElement.dataset.light=String(light);
    // Nút trên thanh đầu hiện chế độ sẽ chuyển sang.
    $('theme-toggle').dataset.icon=light?'moon':'sun';
    Pulse.labels();
    sizeLabel();
  }
  function swatches(list){
    const row=el('div','palettes');
    for(const [key,name,bg,accent,lightBg,lightAccent] of themes){
      const button=el('button','sample',name);
      const art=el('span');
      art.style.setProperty('--sample-bg',bg);
      art.style.setProperty('--sample-accent',accent);
      art.style.setProperty('--sample-light-bg',lightBg);
      art.style.setProperty('--sample-light-accent',lightAccent);
      button.prepend(art);
      button.setAttribute('aria-pressed',String(key===settings.theme));
      button.onclick=()=>persistSettings({theme:key});
      row.append(button);
    }
    list.append(row);
  }
  let timer;
  function notice(message){
    const out=$('feedback');
    clearTimeout(timer);
    out.hidden=false;
    out.textContent=message;
    timer=setTimeout(()=>out.hidden=true,3300);
  }
  function sizeLabel(){
    const full=innerWidth>=850,button=$('expand');
    button.replaceChildren(Pulse.icon(full?'shrink':'expand'));
    button.dataset.label=full?tr('Compact','Thu gọn'):tr('Full View','Mở rộng');
    button.title=full?tr('Switch to compact view','Chuyển sang cửa sổ thu gọn'):tr('Expand to full view','Chuyển sang cửa sổ đầy đủ');
    button.setAttribute('aria-label',button.title);
  }
  function init(){
    matchMedia('(prefers-color-scheme: light)').addEventListener('change',theme);
    let last='',pending=false;
    const restore=(layout)=>invoke('window_layout',layout).catch(()=>notice(tr('Could not resize','Không đổi được kích thước')));
    const load=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}};
    const saved=load('qp-window');
    if(saved)restore({...saved,width:saved.width>=850?854:560});
    async function remember(){
      if(document.hidden||pending||innerWidth<360||innerHeight<460)return;
      pending=true;
      try{
        const [x,y,max]=await invoke('geometry');
        if(max)return;
        const layout=JSON.stringify({width:innerWidth,height:innerHeight,position:[x,y]});
        if(last!==layout){
          localStorage.setItem('qp-window',layout);
          localStorage.setItem(innerWidth<850?'qp-compact':'qp-full',layout);
          last=layout;
        }
      }catch{}finally{pending=false;}
    }
    setInterval(remember,1500);
    let resize;
    window.addEventListener('resize',()=>{sizeLabel();clearTimeout(resize);resize=setTimeout(remember,350)});
    $('theme-toggle').onclick=()=>persistSettings({appearance:document.documentElement.dataset.light==='true'?'dark':'light'});
    $('expand').onclick=async()=>{
      await remember();
      const full=innerWidth>=850;
      const value=load(full?'qp-compact':'qp-full');
      await restore({width:full?560:854,height:value?.height??(full?880:820),position:null});
    };
    window.quickAction=async action=>{
      if(action==='copy'){await refresh(false);Pulse.quickCopy();}
      else if(action==='refresh')refresh(true);
      else if(action==='privacy')$('privacy').click();
      else document.querySelector(action==='pass'?'[data-view=handover]':'[data-view=settings]').click();
    };
  }
  function timeline(rows){
    const root=$('timeline'),now=Date.now();
    const live=rows.filter(r=>r.fresh&&r.limits[0].reset>now);
    const span=Math.max(...live.map(r=>r.limits[0].reset-now),3600000);
    root.replaceChildren();
    if(!live.length)return;
    // Tên trục và chú giải nằm cùng một dòng, mốc giờ đặt đúng vạch lưới 25%.
    const head=el('div','lane-key');
    head.append(el('strong','',tr('Session timeline','Dòng thời gian phiên')));
    for(const [cls,text] of [['wait',tr('Wait','Chờ')],['uncertain',tr('No estimate','Chưa đủ mẫu')],['reset',tr('Reset','Cấp lại')]]){
      const key=el('span','',text);
      key.prepend(el('i','key-'+cls));
      head.append(key);
    }
    root.append(head);
    for(const {id,limits,p} of live.sort((a,b)=>ORDER.indexOf(a.id)-ORDER.indexOf(b.id))){
      const w=limits[0],insight=quotaInsight(p,p.windows.find(x=>x.id==='session'));
      const lane=el('div','lane'),track=el('div','rail'),line=el('div','segment');
      line.style.width=100*(w.reset-now)/span+'%';
      line.style.background='var(--p-'+id+')';
      if(!w.rem||w.end){
        const wait=el('i','wait');
        wait.style.width=100*(w.reset-(w.rem?w.end:now))/(w.reset-now)+'%';
        line.append(wait);
      }else if(!insight?.end)line.classList.add('uncertain');
      track.append(line);
      lane.append(el('span','',SHORT_NAMES[id]),track);
      lane.title=fmtReset(new Date(w.reset).toISOString())+' · '+(!w.rem?tr('Exhausted','Đã hết'):runwayLabel(insight)||tr('No estimate','Chưa đủ mẫu'));
      root.append(lane);
    }
    const ticks=el('div','ticks');
    for(let i=0;i<=4;i++)ticks.append(el('span','',new Date(now+span*i/4).toLocaleTimeString(dict().locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})));
    root.append(ticks);
  }
  let renderKey="",cursorAt=null,metric=1,quotaMode='session',span=6,provider='all',report=null,usage=[],weekly=null,stamp=0,loading=false,failed=false;
  function fmtSpan(sec){
    const totalMin=Math.max(1,Math.ceil(sec/60));
    const d=Math.floor(totalMin/1440),h=Math.floor((totalMin%1440)/60),m=totalMin%60;
    if(settings.language==='vi'){
      if(d>0)return h>0?`${d} ngày ${h} giờ`:`${d} ngày`;
      if(h>0)return m>0?`${h} giờ ${m} phút`:`${h} giờ`;
      return `${m} phút`;
    }
    if(d>0)return h>0?`${d}d ${h}h`:`${d}d`;
    if(h>0)return m>0?`${h}h ${m}m`:`${h}h`;
    return `${m}m`;
  }
  async function history(force=false){
    if(loading)return;
    if(!force&&Date.now()-stamp<60000)return;
    loading=true;
    if(!report) for(const node of [$('summary-chart'),$('report-chart')]){
      const placeholder=el('div','skeleton');
      placeholder.setAttribute('role','status');
      placeholder.setAttribute('aria-label',tr('Loading…','Đang tải…'));
      node.replaceChildren(placeholder);
    }
    const end=new Date(),start=new Date();
    start.setDate(start.getDate()-7);
    try{
      const [raw,points,week]=await Promise.all([
        invoke('run_report',{args:['--from',fmtDateLocal(start),'--to',fmtDateLocal(end),'--offset',String(-end.getTimezoneOffset())]}),
        invoke('quota_history').catch(()=>null),
        invoke('weekly_history').catch(()=>null),
      ]);
      const next=JSON.parse(raw);
      const key=JSON.stringify([next.providers.map(p=>p.series),points,week,Math.floor(Date.now()/300000),settings.language]);
      stamp=Date.now();
      if(key===renderKey&&!failed)return;
      renderKey=key;report=next;usage=points;weekly=week;failed=false;
    }catch{failed=true;stamp=Date.now();}
    finally{loading=false;}
    plot();
  }
  const dotObserver=new ResizeObserver(entries=>{
    for(const {target,contentRect:{width,height}} of entries){
      if(!width||!height)continue;
      const ratio=target.viewBox.baseVal.width/width;
      for(const dot of target.querySelectorAll('ellipse')){
        dot.setAttribute('rx',3*ratio);dot.setAttribute('ry',480/height);
      }
    }
  });
  function plot(){
    for(const root of [$('report-chart'),$('summary-chart')]){
      const oldChart=root.querySelector('svg.chart');
      if(oldChart)dotObserver.unobserve(oldChart);
      const refocus=oldChart && document.activeElement===oldChart;
      const isWeekly=metric===0&&quotaMode==='weekly';
      const controlsKey=JSON.stringify([settings.language,provider,metric,quotaMode,span]);
      const saved=root.querySelector('.chart-controls');
      const same=saved&&saved.dataset.key===controlsKey;
      for(const child of [...root.children])if(!same||child!==saved)child.remove();
      const top=el('div','chart-controls'),select=el('select');
      select.setAttribute('aria-label',tr('Source','Nguồn'));
      for(const id of ['all',...ORDER])select.add(new Option(SHORT_NAMES[id]||tr('All','Tất cả'),id));
      select.value=provider;select.onchange=()=>{provider=select.value;plot()};
      const group=(args,value,set)=>{
        const box=el('div','s-seg');
        for(const [key,text] of args){
          const b=el('button',key===value?'s-opt on':'s-opt',text);
          b.onclick=()=>{set(key);plot();};
          box.append(b);
        }
        return box;
      };
      const spans=isWeekly?[[24,'24H'],[168,'7D'],[720,'30D']]:[[1,'1H'],[6,'6H'],[24,'24H'],[168,'7D']];
      top.append(group([[0,'Quota'],[1,'Token'],[2,'Cache'],[3,'Output']],metric,x=>{
        metric=x;
        if(metric!==0&&span>168)span=168;
        if(metric===0&&quotaMode==='weekly'&&span<24)span=168;
      }));
      if(metric===0)top.append(group([['session',tr('Session','Phiên')],['weekly',tr('Weekly','Tuần')]],quotaMode,x=>{
        quotaMode=x;
        if(x==='weekly')span=168;
        else if(span>168)span=168;
      }));
      top.append(select,group(spans,span,x=>span=x));
      top.dataset.key=controlsKey;
      if(!same)root.append(top);
      if((failed&&!report)||metric===0&&(isWeekly?!weekly:!usage)){
        const retry=el('button','s-opt',tr('Loading failed · Retry','Lỗi tải · Thử lại'));
        retry.onclick=()=>history(true);root.append(retry);continue;
      }
      if(!report)continue;
      if(failed)root.append(el('small','',tr('Refresh failed · Last reading','Lỗi cập nhật · Lần đọc cuối')));
      const count=span===1?12:span===168?28:span===720?30:24,step=span*3600/count;
      const end=(Math.floor(stamp/300000)+1)*300,start=end-count*step;
      const quotaPoints=isWeekly?(weekly?.points||[]):(usage||[]);
      const series=ORDER.filter(id=>provider==='all'||id===provider).map(id=>{
        const bins=Array(count).fill(null);
        const points=metric===0?quotaPoints.filter(r=>r[0]===id).map(r=>[r[1],r[2]]):report.providers.find(p=>p.provider===id)?.series||[];
        for(const point of points){
          const n=Math.floor((point[0]-start)/step);
          if(n>=0&&n<count)bins[n]=metric?(bins[n]||0)+point[metric]:settings.usageDisplay==='used'?100-point[1]:point[1];
        }
        return {id,bins};
      });
      const format=x=>x==null?'—':metric?fmtTok(x):quotaLabel(settings.usageDisplay==='used'?100-x:x,settings);
      const max=Math.max(...series.flatMap(s=>s.bins));
      if(!series.some(s=>s.bins.some(x=>x!==null))){
        root.append(el('p','mono-muted',tr('No samples for this period','Chưa có mẫu trong khoảng này')));continue;
      }
      const width=Math.max(240,root.clientWidth-45);
      const svg=svgEl('svg',{viewBox:'0 0 '+width+' 160',preserveAspectRatio:'none',class:'chart'});
      const x=i=>8+(width-16)*i/(count-1);
      const label=el('div','chart-key');
      const cursor=svgEl('line',{y1:0,y2:160,stroke:'var(--secondary)','stroke-dasharray':'3 4','vector-effect':'non-scaling-stroke'});
      const time=t=>localTime(t*1000,span>=168);
      const inViewResets=isWeekly?(weekly?.resets||[]).filter(r=>(provider==='all'||r.provider===provider)&&ORDER.includes(r.provider)&&r.at>=start&&r.at<=end):[];
      // Lưới dùng chung công thức trục đứng với dữ liệu nên vạch trùng giá trị ghi bên trái.
      const y=v=>154-148*v/(max||1);
      for(const n of [0,.25,.5,.75,1])svg.append(svgEl('line',{class:'grid-line',x1:0,x2:width,y1:y(max*n),y2:y(max*n),'vector-effect':'non-scaling-stroke'}));
      for(const r of inViewResets){
        const rx=x(Math.max(0,Math.min(count-1,Math.floor((r.at-start)/step))));
        const attrs={x1:rx,x2:rx,y1:0,y2:160,class:r.early?'reset-mark early':'reset-mark',stroke:'var(--p-'+r.provider+')','stroke-width':1.5,'vector-effect':'non-scaling-stroke'};
        if(!r.early)attrs['stroke-dasharray']='4 3';
        svg.append(svgEl('line',attrs));
      }
      for(const {id,bins} of series){
        let path='';
        bins.forEach((v,i)=>{
          if(v==null)return;
          const at=y(v);
          path+=(i===0||bins[i-1]==null?'M':'L')+x(i)+' '+at+' ';
          if(v!=null)svg.append(svgEl('ellipse',{cx:x(i),cy:at,rx:3,ry:3,fill:'var(--p-'+id+')'}));
        });
        svg.append(svgEl('path',{d:path,fill:'none',stroke:'var(--p-'+id+')','stroke-width':2,'vector-effect':'non-scaling-stroke'}));
      }
      svg.append(cursor);
      const tip=el('div','chart-tip');
      tip.hidden=true;
      tip.setAttribute('aria-hidden','true');
      svg.setAttribute('role','slider');
      svg.setAttribute('tabindex','0');
      svg.setAttribute('aria-label',tr('Reading time','Thời điểm đo'));
      svg.setAttribute('aria-valuemin','0');
      svg.setAttribute('aria-valuemax',count-1);
      let current;
      function show(i){
        current=i;
        cursor.setAttribute('x1',x(i));cursor.setAttribute('x2',x(i));
        label.replaceChildren(el('strong','',time(start+i*step)));
        for(const {id,bins} of series){
          const value=el('span','',SHORT_NAMES[id]+' '+format(bins[i]));
          value.prepend(el('i','dot '+id));label.append(value);
        }
        svg.setAttribute('aria-valuenow',i);
        svg.setAttribute('aria-valuetext',Array.from(label.children,c=>c.textContent).join(', '));
      }
      function inspect(i){
        i=Math.max(0,Math.min(count-1,i));
        if(i===current&&!tip.hidden)return;
        cursorAt=i===count-1?null:start+i*step;
        show(i);
        tip.replaceChildren(...Array.from(label.children,c=>c.cloneNode(true)));
        tip.firstChild.textContent=time(start+i*step)+' – '+time(start+(i+1)*step);
        if(metric)series.forEach(({id,bins},n)=>{
          if(bins[i]!=null)tip.children[n+1].lastChild.textContent=SHORT_NAMES[id]+' '+bins[i].toLocaleString(dict().locale);
        });
        tip.hidden=false;
        const point=svg.getBoundingClientRect(),box=frame.getBoundingClientRect();
        const left=point.left-box.left+x(i)*point.width/width;
        const pos=left+tip.offsetWidth+12>box.width?left-tip.offsetWidth-12:left+12;
        tip.style.left=Math.max(0,Math.min(pos,box.width-tip.offsetWidth))+'px';
      }
      svg.onpointerdown=svg.onpointermove=e=>{
        const rect=svg.getBoundingClientRect();
        inspect(Math.round(((e.clientX-rect.left)*width/rect.width-8)*(count-1)/(width-16)));
      };
      svg.onpointerleave=svg.onblur=()=>{tip.hidden=true};
      svg.onkeydown=e=>{
        if(e.key==='Escape'){tip.hidden=true;return;}
        const next={ArrowLeft:current-1,ArrowRight:current+1,ArrowDown:current-1,ArrowUp:current+1,Home:0,End:count-1}[e.key];
        if(typeof next==='number'){e.preventDefault();inspect(next);}
      };
      const axis=el('div','spread mono-muted');
      axis.append(el('span','',time(start)),el('span','',tr('Peak in view ','Đỉnh trong khung ')+format(max)),el('span','',time(start+(count-1)*step)));
      const frame=el('div','plot-frame'),scale=el('div','scale');
      for(const n of [max,max/2,0]){
        const mark=el('span','',format(n));
        mark.style.top=y(n)/1.6+'%';
        scale.append(mark);
      }
      frame.append(scale,svg,tip);
      dotObserver.observe(svg);
      root.append(frame,axis,label);
      if(isWeekly){
        const notes=el('div','weekly-notes');
        const nowSec=Math.floor(Date.now()/1000);
        for(const s of (weekly?.surplus||[]).filter(item=>(provider==='all'||item.provider===provider)&&ORDER.includes(item.provider))){
          const pct=Math.round(s.excess);
          const left=fmtSpan(Math.max(60,s.resetsAt-nowSec));
          const text=settings.language==='vi'
            ?`${SHORT_NAMES[s.provider]} · Dư ${pct}% · Cấp lại sau ${left}`
            :`${SHORT_NAMES[s.provider]} · ${pct}% spare · Resets in ${left}`;
          const row=el('div','weekly-row surplus',text);
          row.prepend(el('i','dot '+s.provider));
          notes.append(row);
        }
        for(const r of inViewResets.filter(item=>item.early).sort((a,b)=>b.at-a.at).slice(0,3)){
          const text=SHORT_NAMES[r.provider]+' · '+tr('Early reset ','Cấp lại sớm ')+localTime(r.at*1000,true);
          const row=el('div','weekly-row reset',text);
          row.prepend(el('i','dot '+r.provider));
          notes.append(row);
        }
        if(notes.childElementCount)root.append(notes);
      }
      if(refocus)svg.focus({preventScroll:true});
      show(cursorAt==null?count-1:Math.max(0,Math.min(count-1,Math.floor((cursorAt-start)/step))));
    }
  }
  function analysis(root,r){
    const models=new Map(),hours=Array(24).fill(0);
    for(const p of r.providers){
      for(const [m,t] of p.models||[]){
        const key=SHORT_NAMES[p.provider]+' · '+(m||tr('Unknown model','Chưa rõ model'));
        models.set(key,(models.get(key)||0)+t);
      }
      for(const [at,total] of p.series||[])hours[new Date(at*1000).getHours()]+=total;
    }
    if(!models.size)return;
    const peak=hours.indexOf(Math.max(...hours));
    root.append(el('p','',tr('Busiest hour','Giờ cao điểm')+' ('+[r.from,r.to].map(d=>shortDate(new Date(d.slice(0,10)+'T12:00'))).join(' – ')+')'+' · '+peak+':00 · '+fmtTok(hours[peak])+' tokens'));
    const list=el('details');
    list.append(el('summary','',tr('Tokens by model','Token theo model')));
    for(const [key,t] of [...models].sort((a,b)=>b[1]-a[1])){
      const row=el('div','spread');row.append(el('span','',key),el('strong','',fmtTok(t)));list.append(row);
    }
    root.append(list);
  }
  return {themeName:()=> (themes.find(([key])=>key===settings.theme)||themes[0])[1],init,theme,notice,swatches,timeline,fmtSpan,history,analysis,plot};
})();
