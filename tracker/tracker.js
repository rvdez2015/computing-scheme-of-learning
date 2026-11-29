'use strict';
const $ = id=>document.getElementById(id);
const status = message=>$('status').textContent=message;
const element=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el};
const schema=`
 CREATE TABLE IF NOT EXISTS plan_links(grp TEXT,seq INTEGER,title TEXT,url TEXT,PRIMARY KEY(grp,seq,title));
 CREATE TABLE IF NOT EXISTS pupils(grp TEXT,name TEXT,PRIMARY KEY(grp,name));
 CREATE TABLE IF NOT EXISTS performance(grp TEXT,seq INTEGER,title TEXT,pupil TEXT,value TEXT,edited INTEGER,PRIMARY KEY(grp,seq,title,pupil));
 CREATE TABLE IF NOT EXISTS timetable(id INTEGER PRIMARY KEY CHECK(id=1), weeks TEXT, filename TEXT);
 CREATE TABLE IF NOT EXISTS activities(week TEXT,day INTEGER,period TEXT,kind TEXT,name TEXT,place TEXT,PRIMARY KEY(week,day,period));
 CREATE TABLE IF NOT EXISTS lessons(grp TEXT,seq INTEGER,title TEXT,planned TEXT,workbook_done INTEGER,PRIMARY KEY(grp,seq));
 CREATE TABLE IF NOT EXISTS taught(grp TEXT,seq INTEGER,title TEXT,actual TEXT,PRIMARY KEY(grp,seq,title));`;
let engine,storage,db,weeks={},editing=null;
function query(sql,params=[]) {
  const stmt=db.prepare(sql,params), rows=[];
  try{while(stmt.step()) rows.push(stmt.get());}finally{stmt.free();}
  return rows;
}
function load(bytes){db?.close();db=new engine.Database(bytes);db.run(schema);}
function transaction(action,write=true){
  return new Promise((resolve,reject)=>{
    const tx=storage.transaction('db',write?'readwrite':'readonly'),store=tx.objectStore('db');
    let failure;
    const request=store.get('active');
    request.onsuccess=()=>{try{
      load(request.result);
      action();
      if(write) store.put(db.export(),'active');
    }catch(error){failure=error;tx.abort()}};
    tx.oncomplete=()=>{render();resolve()};
    tx.onabort=()=>reject(failure||tx.error||Error('Save failed.'));
  });
}
function backfillCompleted(){
  // Use the workbook date as a proxy only when the lesson could already have happened.
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const fields=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  const cutoff=[fields.year,fields.month,fields.day].join('-');
  db.run(`INSERT OR IGNORE INTO taught(grp,seq,title,actual,source)
          SELECT grp,seq,title,planned,'workbook' FROM lessons
          WHERE workbook_done=1 AND planned BETWEEN '1900-01-01' AND ?
          AND date(planned)=planned`,[cutoff]);
}
const refresh=()=>transaction(()=>{},false);
function currentWeeks(){return JSON.parse(query('SELECT weeks FROM timetable')[0]?.[0]||'{}')}
function table(headings){
  const t=element('table',''),r=t.createTHead().insertRow();
  headings.forEach(h=>r.append(element('th',h)));return t;
}
function button(text,action){const b=element('button',text);b.onclick=action;return b}
function idOf(slot){return JSON.stringify(slot)}
function labelOf([w,d,p]){return 'Week '+w+' · '+weekdays[d]+' · '+(weeks[w]?.find(r=>r.key===p)?.label||p)}
function edit(slot,existing){
  editing=existing?slot:null;
  $('slotTitle').textContent=labelOf(slot);$('kind').value=existing?.[3]||'Duty';
  $('name').value=existing?.[4]||'';$('place').value=existing?.[5]||'';
  $('remove').hidden=!existing;
  const occupied=new Set(query('SELECT week,day,period FROM activities').map(idOf));
  const select=$('destination');select.replaceChildren();
  for(const [w,rows] of Object.entries(weeks)) for(const row of rows) row.cells.forEach((cell,d)=>{
    const dest=[w,d,row.key],key=idOf(dest);
    if(!cell&&(!occupied.has(key)||key===idOf(slot))) select.add(new Option(labelOf(dest),key));
  });
  if([...select.options].some(o=>o.value===idOf(slot)))select.value=idOf(slot);
  $('editor').showModal();
}
function periodHeading(period){
  const heading=element('th',period.label);
  heading.scope='row';
  const time=periodTimes[period.key];
  if(time) heading.append(element('small',time));
  return heading;
}
let plans=new Map();
function render(){
  plans=nextLessons();
  weeks=currentWeeks();
  const week=$('week').value,activities=query('SELECT week,day,period,kind,name,place FROM activities');
  const indexed=new Map(activities.map(a=>[idOf(a.slice(0,3)),a]));
  const grid=$('grid');grid.replaceChildren();
  if(!weeks[week]) grid.textContent='Upload your Week A/B timetable to see teaching and free periods.';
  else{
    const t=table(['Period',...weekdays]),body=t.createTBody();
    for(const row of weeks[week]){
      const tr=body.insertRow();tr.append(periodHeading(row));
      row.cells.forEach((cell,day)=>{
        const td=tr.insertCell(),slot=[week,day,row.key],a=indexed.get(idOf(slot));
        if(cell){td.textContent=cell.split('\n').filter(v=>v.trim()&&v.trim()!=='RV').join('\n');appendPlan(td,cell.split('\n')[0].trim(),plans);if(a)td.className='clash'}
        else td.append(button(a?a[3]+' · '+a[4]+(a[5]?' · '+a[5]:''):'+ Add',()=>edit(slot,a)));
      });
    }grid.append(t);
  }
  const conflicts=$('conflicts');conflicts.replaceChildren();
  const clashes=activities.filter(a=>getSlot(weeks,...a.slice(0,3))!=='');
  if(clashes.length)conflicts.append(element('h3','Activities needing a new slot'));
  for(const a of clashes){const p=element('p',labelOf(a)+' · '+a[3]+' · '+a[4]+' ');p.append(button('Review',()=>edit(a.slice(0,3),a)));conflicts.append(p)}
  const groups=query('SELECT DISTINCT grp FROM lessons ORDER BY grp'),sel=$('group'),previous=sel.value;
  sel.replaceChildren(...groups.map(([g])=>new Option(g,g)));
  if(groups.some(([g])=>g===previous))sel.value=previous;
  renderLessons();renderDay();
}
function renderDay(){
  const area=$('daily');area.replaceChildren();
  const day=new Date($('day').value+'T12:00:00').getDay()-1;
  if(!(day>=0&&day<5)||!weeks[$('week').value]){area.textContent='Choose a teaching day and its timetable week.';return}
  const t=table(['Period','Class or activity','Next lesson']),body=t.createTBody();
  for(const period of weeks[$('week').value]){
    const raw=period.cells[day],code=raw.split('\n')[0].trim();
    const activity=query('SELECT kind,name FROM activities WHERE week=? AND day=? AND period=?',[$('week').value,day,period.key])[0];
    if(!code&&!activity&&!periodTimes[period.key])continue;
    const tr=body.insertRow();tr.append(periodHeading(period));
    tr.insertCell().textContent=code||activity?.join(' · ')||({'lesson 5b':'Lunch',break:'Break'}[period.key]||'Free');
    appendPlan(tr.insertCell(),code,plans);
  }area.append(t);
}
function renderLessons(){
  const group=$('group').value,area=$('records');area.replaceChildren();
  renderSummary(group);
  if(!group){area.textContent='Import the lesson tracker to view planned dates and record teaching.';return}
  const t=table(['Lesson','Planned','Workbook mark','Actual date taught','Student performance']),body=t.createTBody();
  for(const [seq,title,planned,done,actual,source] of query('SELECT l.seq,l.title,l.planned,l.workbook_done,t.actual,t.source FROM lessons l LEFT JOIN taught t USING(grp,seq,title) WHERE grp=? ORDER BY seq',[group])){
    const tr=body.insertRow();[title,planned||'—',done?'Completed':'—'].forEach(v=>tr.insertCell().textContent=v);
    const date=document.createElement('input');date.type='date';date.value=actual||'';date.setAttribute('aria-label','Actual date for '+title);
    date.onchange=()=>perform(()=>transaction(()=>{db.run("INSERT OR REPLACE INTO taught(grp,seq,title,actual,source) VALUES(?,?,?,?,'manual')",[group,seq,title,date.value])}),'Lesson record saved.');
    const cell=tr.insertCell();cell.append(date);
    if(source==='workbook') cell.append(element('small','From workbook date'));
    else if(done&&!actual) cell.append(element('small','Enter teaching date'));
    tr.insertCell().append(button('Scores',()=>openMarks(group,seq,title)));
  }area.append(t);
}
async function perform(action,message){
  try{await action();status(message)}catch(e){status(e.message);if(storage) await refresh().catch(()=>{})}
}
for(const id of ['timetable','lessons']){
  $(id).onchange=async event=>{
    const file=event.target.files[0];if(!file)return;
    await perform(async()=>{
      const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());
      if(id==='timetable'){
        const updated=readTimetable(book);
        await transaction(()=>db.run('INSERT OR REPLACE INTO timetable VALUES(1,?,?)',[JSON.stringify(updated),file.name]));
      }else{
        const rows=readLessons(book);
        await transaction(()=>{db.run("DELETE FROM taught WHERE source='workbook'");db.run('DELETE FROM lessons');db.run('DELETE FROM performance WHERE edited=0');importPerformance(book,rows);for(const row of rows)db.run('INSERT INTO lessons VALUES(?,?,?,?,?)',row);backfillCompleted()});
      }
    },file.name+' saved.');event.target.value='';
  };
}
$('activity').onsubmit=e=>{
  e.preventDefault();
  const select=$('destination');if(!select.value){status('Choose an available slot.');return}
  const slot=JSON.parse(select.value),name=$('name').value.trim();
  if(!name){$('name').focus();return}
  perform(async()=>{await transaction(()=>{
    if(getSlot(currentWeeks(),...slot)!=='')throw Error('This period is now occupied. Choose another slot.');
    if(editing) db.run('DELETE FROM activities WHERE week=? AND day=? AND period=?',editing);
    db.run('INSERT INTO activities VALUES(?,?,?,?,?,?)',[...slot,$('kind').value,name,$('place').value.trim()]);
  });$('editor').close()},'Activity saved.');
};
$('remove').onclick=()=>perform(async()=>{await transaction(()=>db.run('DELETE FROM activities WHERE week=? AND day=? AND period=?',editing));$('editor').close()},'Activity removed.');
$('cancel').onclick=()=>$('editor').close();
const today=new Date();today.setDate(today.getDate()+(today.getDay()===6?2:today.getDay()===0?1:0));
$('day').value=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
$('day').onchange=renderDay;
$('week').onchange=render;$('group').onchange=renderLessons;
$('backup').onclick=()=>perform(async()=>{await refresh();const url=URL.createObjectURL(new Blob([db.export()]));const a=element('a','');a.href=url;a.download='lesson-tracker.sqlite';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)},'SQLite export ready.');
(async()=>{
  engine=await initSqlJs();
  storage=await new Promise((resolve,reject)=>{const request=indexedDB.open('scheme-lesson-tracker',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('db');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
  await transaction(()=>{
    if(!query('PRAGMA table_info(taught)').some(row=>row[1]==='source')){
      db.run("ALTER TABLE taught ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'");
      backfillCompleted();
    }
  });status(query('SELECT filename FROM timetable')[0]?.[0]||'Choose your timetable workbook to begin.');
})().catch(e=>status('Could not open the tracker. '+e.message));
