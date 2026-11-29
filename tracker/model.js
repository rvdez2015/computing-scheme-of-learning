'use strict';
const weekdays = ['Monday','Tuesday','Wednesday','Thursday','Friday'];
const periodTimes = {
  'registration':'08:25–08:45', 'de-registration':'16:20–16:30', 'lesson 5b':'12:50–14:05',
  'lesson 1':'08:45–09:30', 'lesson 2':'09:30–10:15', 'break':'10:15–10:35',
  'lesson 3':'10:35–11:20', 'lesson 4':'11:20–12:05', 'lesson 5a':'12:05–12:50',
  'lesson 6':'14:05–14:50', 'lesson 7':'14:50–15:35', 'lesson 8':'15:35–16:20'
};
function readText(cell) {
  const value = cell.value;
  if (value == null) return '';
  if (typeof value === 'object' && 'formula' in value) return String(value.result ?? '').trim();
  const text = cell.text;
  if (text?.richText) return text.richText.map(run => run.text).join('').trim();
  return String(text ?? '').trim();
}
function readTimetable(book) {
  const weeks = {};
  for (const sheet of book.worksheets) {
    const match = sheet.name.match(/week\s*([ab])\b|week\s*([ab])\(/i);
    if (!match) continue;
    const week = (match[1] || match[2]).toUpperCase();
    if (weeks[week]) throw Error('Duplicate Week '+week+' sheet.');
    let columns, periods = [], seen = new Set();
    sheet.eachRow(row => {
      if (!columns) {
        const headings = row.values.map((_,i) => readText(row.getCell(i)).replace(/\s/g,'').toLowerCase());
        const candidate = weekdays.map(day => headings.findIndex(h => h === day.toLowerCase() || h === (day+week).toLowerCase()));
        if (candidate.every(i => i > 1)) columns = candidate;
        return;
      }
      const label = readText(row.getCell(1)).replace(/^(Monday|Tuesday|Wednesday|Thursday|Friday)\s+/i,'').replace(/\s+/g,' ');
      if (!label) return;
      const key = label.toLowerCase();
      if (seen.has(key)) throw Error('Duplicate period in Week '+week+': '+label);
      seen.add(key);
      periods.push({label,key,cells:columns.map(i=>readText(row.getCell(i)))});
    });
    if (!columns || !periods.length) throw Error('Week '+week+' needs weekday headings and named periods.');
    weeks[week] = periods;
  }
  if (!weeks.A || !weeks.B) throw Error('Choose a timetable with both Week A and Week B worksheets.');
  return weeks;
}
function getSlot(weeks,week,day,period) {
  return weeks[week]?.find(row=>row.key===period)?.cells[day];
}
function readLessons(book) {
  const lessons = [];
  const configs = [
    ['Y5',['5A','5B'],4,5,4],['Y6',['6A','6B'],4,5,4],
    ['Y7',['7A','7B'],4,5,4],['Y7 AI',['AI · 7A','AI · 7B'],4,5,4],
    ['Y8',['8A','8B'],4,5,3],['Y9',['9Z/Co1'],3,4,3],
    ['Y10',['10C/Co1'],3,4,2],['Y11',['11B/Co1'],4,5,3]
  ];
  for (const [name,classes,titleCol,doneCol,start] of configs) {
    const sheet = book.getWorksheet(name);
    if (!sheet) continue;
    sheet.eachRow((row,n) => {
      if (n < start) return;
      const title = readText(row.getCell(titleCol));
      if (!title) return;
      classes.forEach((group,index)=>{
        const date = row.getCell(index+1).value;
        const planned = Object.prototype.toString.call(date) === '[object Date]' ? date.toISOString().slice(0,10) : '';
        const secondClassColumn={Y5:22,Y6:21,Y7:22,'Y7 AI':22,Y8:19};
        const completed=index===1?secondClassColumn[name]:doneCol;
        lessons.push([group,n,title,planned,/^y(es)?$/i.test(readText(row.getCell(completed)))?1:0]);
      });
    });
  }
  if (!lessons.length) throw Error('No recognised lesson worksheets found.');
  return lessons;
}
if(typeof module!=='undefined') module.exports={readTimetable,getSlot,readLessons};
