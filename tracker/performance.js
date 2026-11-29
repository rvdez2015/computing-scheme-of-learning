// Group markers in the first header row identify the start of each roster.
function importPerformance(book,lessons){
  const sheets={'5':'Y5','6':'Y6','7':'Y7','8':'Y8','9':'Y9','10':'Y10','11':'Y11'};
  const layouts=new Map();
  for(const [group,seq,title] of lessons){
    if(!layouts.has(group)){
      const year=group.match(/\d+/)[0], sheet=book.getWorksheet(group.startsWith('AI')?'Y7 AI':sheets[year]);
      const header=sheet.getRow(+year<=8?2:1);
      let start=year==='11'?7:6,end=header.cellCount,maximum=start-1;
      if(+year<=8){
        const top=sheet.getRow(1), markers=[];
        top.eachCell((cell,col)=>{if(col>=6 && (!cell.isMerged || cell.master.address===cell.address) && /^\d[AB]$/i.test(readText(cell)))markers.push([readText(cell),col])});
        const code=group.split(' ').pop(),index=markers.findIndex(([g])=>g===code);
        if(index<0){layouts.set(group,null);continue}
        start=markers[index][1];
        end=markers[index+1]?markers[index+1][1]-1:end;
        maximum=year==='6'?null:start-1;
      }
      const pupils=[];
      for(let col=start;col<=end;col++){
        const name=readText(header.getCell(col));
        if(/^(completed|m[a-z]*\s*score)$/i.test(name))break;
        if(name)pupils.push([name,col]);
      }
      for(const [name] of pupils)db.run('INSERT OR IGNORE INTO pupils VALUES(?,?)',[group,name]);
      layouts.set(group,{sheet,pupils,maximum});
    }
    const layout=layouts.get(group);if(!layout)continue;
    const row=layout.sheet.getRow(seq);
    function storeValue(pupil,value){
      if(!value)return;
      db.run('INSERT INTO performance VALUES(?,?,?,?,?,0) ON CONFLICT(grp,seq,title,pupil) DO UPDATE SET value=excluded.value WHERE performance.edited=0',[group,seq,title,pupil,value]);
    }
    if(layout.maximum)storeValue('',readText(row.getCell(layout.maximum)));
    for(const [pupil,col] of layout.pupils)storeValue(pupil,readText(row.getCell(col)));
  }
}

function openMarks(group,seq,title){

  const values=new Map(query('SELECT pupil,value FROM performance WHERE grp=? AND seq=? AND title=?',[group,seq,title]));
  $('markTitle').textContent=group+' · '+title;
  const maximum=$('maximum');maximum.value=values.get('')||'';
  const t=table(['Student','Score or status','Percentage']),body=t.createTBody();
  for(const [pupil] of query('SELECT name FROM pupils WHERE grp=? ORDER BY name COLLATE NOCASE',[group])){
    const tr=body.insertRow();tr.insertCell().textContent=pupil;
    const input=document.createElement('input');input.value=values.get(pupil)||'';input.dataset.pupil=pupil;input.setAttribute('aria-label','Score for '+pupil);
    tr.insertCell().append(input);tr.insertCell();
  }
  function percentages(){for(const tr of body.rows){
    const value=tr.querySelector('input').value.trim();
    tr.lastChild.textContent=value!==''&&Number.isFinite(Number(value))&&Number(maximum.value)>0?Math.round(100*Number(value)/Number(maximum.value))+'%':'—';
  }}
  t.oninput=maximum.oninput=percentages;percentages();
  const add=button('Add student',()=>{
    const name=prompt('Student name')?.trim();if(!name)return;
    if([...body.rows].some(r=>r.cells[0].textContent===name))return;
    const tr=body.insertRow();tr.insertCell().textContent=name;const input=document.createElement('input');input.dataset.pupil=name;input.setAttribute('aria-label','Score for '+name);tr.insertCell().append(input);tr.insertCell().textContent='—';input.focus();
  });add.type='button';
  $('markRows').replaceChildren(t,add);
  $('markForm').onsubmit=e=>{e.preventDefault();
    const edits=[['',maximum.value],...[...body.querySelectorAll('input')].map(i=>[i.dataset.pupil,i.value.trim()])];
    perform(async()=>{await transaction(()=>{
      for(const [pupil,value] of edits){
        if(pupil)db.run('INSERT OR IGNORE INTO pupils VALUES(?,?)',[group,pupil]);
        if(value!==(values.get(pupil)||''))db.run('INSERT OR REPLACE INTO performance VALUES(?,?,?,?,?,1)',[group,seq,title,pupil,value]);
      }
    });$('markDialog').close()},'Student performance saved.');
  };
  $('closeMarks').onclick=()=>$('markDialog').close();$('markDialog').showModal();
}

function normalTitle(s){
  return s.toLowerCase().replace(/https?:\/\/\S+/g,'').replace(/assesment/g,'assessment').replace(/cummulative/g,'cumulative').replace(/[^a-z0-9]/g,'');
}
function nextLessons(){
  const result=new Map();
  for(const [group] of query('SELECT DISTINCT grp FROM lessons')){
    if(group.startsWith('AI'))continue;
    const rows=query("SELECT title,workbook_done,actual,seq FROM lessons LEFT JOIN taught USING(grp,seq,title) WHERE grp=? ORDER BY seq",[group]);
    const next=rows.findIndex(([,done,date])=>!done&&!date);if(next<0)continue;
    const year=group.match(/^\d+/)?.[0];
    const pages=[];
    for(const [prefix,titles] of Object.entries(schemeTerms)){
      if(prefix.startsWith('year-'+year+'-'))titles.forEach((title,i)=>pages.push({key:normalTitle(title),url:'../'+prefix+String(i+1).padStart(2,'0')+'.html'}));
    }
    const keys=rows.map(([title])=>normalTitle(title));
    const candidates=i=>pages.map((p,j)=>p.key===keys[i]?j:-1).filter(j=>j>=0);
    let matches=candidates(next);
    if(matches.length>1){
      // Neighbouring unique titles anchor repeated assessment titles to their unit.
      for(const direction of [-1,1]){
        for(let i=next+direction;i>=0&&i<keys.length;i+=direction){
          const pos=candidates(i);if(pos.length!==1)continue;
          matches=matches.filter(j=>direction<0?j>pos[0]:j<pos[0]);break;
        }
      }
    }
    const [title,,,seq]=rows[next];
    const saved=query('SELECT url FROM plan_links WHERE grp=? AND seq=? AND title=?',[group,seq,title])[0]?.[0];
    const url=pages.some(page=>page.url===saved)?saved:matches.length===1?pages[matches[0]].url:null;
    result.set(group,{group,seq,title,url,year});
  }
  return result;
}
function appendPlan(cell,code,plans){
  const plan=plans.get(code.replace(/\/Co$/i,''));
  if(!plan)return;
  const item=element(plan.url?'a':'span',plan.title);item.className='lesson-link';
  if(plan.url)item.href=plan.url;
  cell.append(item);
  if(plan.url){
    const presentation=element('a','Present lesson');
    presentation.href=plan.url+'?present';
    presentation.className='lesson-link';
    cell.append(presentation);
  }
  if(!plan.url){
    const select=document.createElement('select');select.setAttribute('aria-label','Choose scheme lesson for '+plan.title);
    select.add(new Option('Choose scheme lesson…',''));
    for(const [prefix,titles] of Object.entries(schemeTerms)){
      if(!prefix.startsWith('year-'+plan.year+'-'))continue;
      titles.forEach((title,i)=>select.add(new Option(prefix.split('-').slice(2,4).join(' ')+' · '+title,'../'+prefix+String(i+1).padStart(2,'0')+'.html')));
    }
    select.onchange=()=>{if(select.value)perform(()=>transaction(()=>db.run('INSERT OR REPLACE INTO plan_links VALUES(?,?,?,?)',[plan.group,plan.seq,plan.title,select.value])),'Scheme lesson linked.')};
    cell.append(select);
  }
}

function renderSummary(group){
  const rows=query(`SELECT p.name,COUNT(CASE WHEN m.value<>'' THEN 1 END),
      json_group_array(json_array(m.value,x.value)) FILTER (WHERE m.value<>'')
    FROM pupils p LEFT JOIN (performance m INNER JOIN lessons l USING(grp,seq,title))
      ON m.grp=p.grp AND m.pupil=p.name
    LEFT JOIN performance x ON x.grp=m.grp AND x.seq=m.seq AND x.title=m.title AND x.pupil=''
    WHERE p.grp=? GROUP BY p.name ORDER BY p.name COLLATE NOCASE`,[group]);
  const area=$('summary');area.replaceChildren();
  if(!rows.length){area.textContent='Import your workbook or add a student under Scores.';return}
  const t=table(['Student','Recorded entries','Marks earned / available','Percentage']),body=t.createTBody();
  for(const [name,count,entries] of rows){
    let earned=0,available=0;
    for(const [mark,max] of JSON.parse(entries||'[]')){
      if(String(mark).trim()!==''&&Number.isFinite(Number(mark))&&Number(max)>0){
        earned+=Number(mark);available+=Number(max);
      }
    }
    const tr=body.insertRow();[name,count,available?earned+' / '+available:'—',available?Math.round(100*earned/available)+'%':'—'].forEach(v=>tr.insertCell().textContent=v);
  }
  area.append(t);
}
