'use strict';
(() => {
  const plan = document.querySelector('main');
  const lesson = location.pathname.split('/').pop();
  const nav = plan.querySelector('nav');
  const el = (tag, value) => Object.assign(document.createElement(tag), {textContent: value});
  const link = (label, url) => Object.assign(el('a', label), {href: url});
  const present = link('Present lesson', '?present');
  nav.prepend(present);
  const resources = el('details', '');
  resources.append(el('summary', 'Lesson resources'));
  nav.after(resources);
  const resourceKey = 'projectx.resources.' + lesson;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(resourceKey)) || {}; } catch {}
  const fields = [['practice','Assessment or practice'], ['json','Assessment JSON']];
  const bankKey = document.currentScript.dataset.bank;
  const published = bankKey ? {practice:'assessments/#' + bankKey} : {};
  function validUrl(value) {
    try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
  }
  function resourceLinks(target, teacher = true) {
    for (const [key,label] of fields) {
      if (!teacher && key === 'json') continue;
      const url = saved[key];
      if (validUrl(url)) target.append(link(label, url));
      else if (published[key]) target.append(link(label, published[key]));
    }
  }
  function renderResources() {
    resources.replaceChildren(el('summary','Lesson resources'));
    const links = el('p','');
    links.className = 'links';
    resourceLinks(links);
    if (bankKey && !saved.json) {
      const download = el('button','Download lesson question-bank JSON');
      download.onclick = async () => {
        try {
          const response = await fetch('assessments/questions.json');
          if (!response.ok) throw Error();
          const topics = await response.json();
          const topic = topics.find(t => bankKey.startsWith(t.id + '-'));
          const index = Number(bankKey.slice(topic.id.length + 1));
          const questions = [...topic.questions,topic.practice,...(topic.extraPractice || [])].filter(q=>q.lesson===index);
          const data = {lessonKey:bankKey,title:topic.lessons[index],questions};
          const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
          const file = link('',url); file.download = bankKey+'.json';file.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
        } catch {download.textContent='Download failed · try again';}
      };
      links.append(download);
    }
    if (links.childElementCount) resources.append(links);
    const form = el('form','');
    form.append(el('p','Save a link for this lesson on this browser. You can paste a shared Drive link.'));
    for (const [key,label] of fields) {
      const row = el('label',label + ' URL ');
      const input = el('input','');
      Object.assign(input,{type:'url',name:key,value:saved[key] || '',placeholder:'https://…'});
      row.append(input); form.append(row);
    }
    const status = el('span',''); status.setAttribute('role','status');
    form.append(el('button','Save links'),status);
    form.onsubmit = e => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      if (Object.values(values).some(v => v && !validUrl(v))) {status.textContent='Enter an http or https link.';return;}
      try {localStorage.setItem(resourceKey,JSON.stringify(values));} catch {status.textContent='This browser could not save the links.';return;}
      saved = values;renderResources();resources.querySelector('[role=status]').textContent='Links saved.';
    };
    resources.append(form);
  }
  renderResources();
  if (!new URLSearchParams(location.search).has('present')) return;
  const title = document.querySelector('header h1').textContent;
  const context = document.querySelector('header p')?.textContent || '';
  const headings = [...plan.querySelectorAll('h2')];
  const contentAfter = name => headings.find(h => h.textContent === name)?.nextElementSibling;
  const combined = contentAfter('Learning and success criteria');
  const aims = combined ? [...combined.children].map(n => n.textContent) :
    ['Learning objective','Success criteria'].map(k => contentAfter(k)?.textContent).filter(Boolean);
  const slides = [{heading:title, lines:aims, label:context}];
  const rows = [...plan.querySelectorAll('tbody tr')];
  const phases = rows.length === 4 ? ['Before you begin','Independent assessment','Review','Revision priority'] :
    ['Retrieval starter','Worked example','Hinge question','Independent practice','Exit ticket'];
  rows.forEach((row,i) => {
    let task = row.cells[1].textContent.split(/ Expected evidence:| Look for this evidence:/)[0];
    if (rows.length===4) {
      task=['Read the assessment instructions. Identify what each question asks you to do.',
        'Complete the assessment independently. Check your work before handing it in.',
        'Compare the worked answer with the mark scheme. Which detail earns each mark?',
        'Write one revision priority and one action you will take before the next assessment.'][i];
    } else {
      if(i===0 && /Elicit an example|from Summative Assessment/.test(task)) task='Recall one idea from your last lesson. How might it help you today?';
      if(i===2 && task.startsWith('Try a second example')) task='Predict the next step in the example. Explain your choice to a partner.';
      if(i===4) task='What can you now do? Give one example that shows how you met this success criterion: '+aims[aims.length-1];
    }
    slides.push({heading:phases[i],label:row.cells[0].textContent,lines:[task]});
  });
  const frame = el('main',''); frame.className='projector';
  const top = el('header',''); top.append(el('span','Computer Science'),link('Return to lesson plan',lesson));
  const stage = el('article',''); stage.setAttribute('aria-live','polite');
  const foot = el('footer','');
  const previous = el('button','← Previous'), next = el('button','Next →'), count = el('span','');
  foot.append(previous,count,next); frame.append(top,stage,foot);
  document.body.replaceChildren(frame);
  let index=0;
  function show(i) {
    index=Math.max(0,Math.min(i,slides.length-1));
    const slide=slides[index];
    stage.replaceChildren(el('small',slide.label),el('h1',slide.heading));
    for(const line of slide.lines) stage.append(el('p',line));
    if (slide.heading==='Independent practice' || slide.heading==='Independent assessment') {
      const area=el('p','');area.className='links';resourceLinks(area,false);stage.append(area);
    }
    previous.disabled=index===0;next.disabled=index===slides.length-1;
    count.textContent=(index+1)+' / '+slides.length;
  }
  previous.onclick=()=>show(index-1);next.onclick=()=>show(index+1);
  window.addEventListener('keydown',e=>{
    if(e.altKey || e.ctrlKey || e.metaKey)return;
    if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();show(index+(e.key==='ArrowRight'?1:-1));}
    if(e.key==='Escape')location.href=lesson;
  });
  show(0);
})();
