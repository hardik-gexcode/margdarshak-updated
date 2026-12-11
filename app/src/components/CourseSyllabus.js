import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, PlayCircle } from 'lucide-react';

export function timeLabel(seconds) {
  const mins = Math.floor(seconds / 60), hours = Math.floor(mins / 60);
  return hours ? hours + 'h ' + (mins % 60) + 'm' : mins ? mins + 'm' : Math.floor(seconds) + 's';
}
function videoTime(seconds) {
  const m = Math.floor(seconds / 60);
  return m + ':' + String(seconds % 60).padStart(2, '0');
}

// Keep lecture order intact and choose the closest cumulative runtime boundary.
// Reserve one lecture for every remaining study week.
export function studyPlan(lectures, weeks) {
  const total = lectures.reduce((s, l) => s + l.duration, 0);
  let start = 0, spent = 0;
  const groups = [];
  for (let week = 1; week <= weeks; week++) {
    const limit = lectures.length - (weeks - week);
    const target = total * week / weeks;
    let end = start;
    while (end < limit) {
      const next = spent + lectures[end].duration;
      if (end > start && week < weeks && Math.abs(spent - target) <= Math.abs(next - target)) break;
      spent = next;
      end++;
    }
    groups.push({ name: 'Study week ' + week, lectures: lectures.slice(start, end) });
    start = end;
  }
  return groups;
}

export default function CourseSyllabus({ course, active, select }) {
  const [params, setParams] = useSearchParams();
  const pace = params.get('pace') === '6' ? '6' : 'official';
  function setPace(value) {
    setParams(value === '6' ? { pace: '6' } : {});
    setExpand(null);
  }
  const [expand, setExpand] = useState(null);
  const six = pace === '6' && !!course.weeks;
  const lessons = course.lectures.map((l, i) => ({ ...l, number: i + 1 }));
  const groups = six ? studyPlan(lessons, 6) : course.syllabus.map((s, i) => ({
    ...s, lectures: lessons.filter(l => l.section === i),
  }));
  return <section className="cp-outline">
    <div className="cp-outline-head"><h2>Full syllabus and lectures</h2>
      {course.weeks && <div className="cp-mode"><button type="button" aria-pressed={!six} onClick={() => setPace('official')}>Original syllabus</button>
        <button type="button" aria-pressed={six} onClick={() => setPace('6')}>6-week study plan</button></div>}
      {six && <p>Margdarshak groups the complete {course.weeks}-week syllabus into six study weeks in the original lecture order.</p>}
      <button type="button" className="cp-text-btn" onClick={() => setExpand(v => !v)}>{expand ? 'Collapse sections' : 'Expand all sections'}</button>
    </div>
    <div key={pace + '-' + expand}>{groups.map((g, i) => {
      const names = [...new Set(g.lectures.map(l => l.section))];
      const topic = six ? names.map(k => course.syllabus[k].name).join(' · ') : g.topic;
      return <details className="cp-unit" key={g.name + i} open={expand === null ? (course.enrolled ? g.lectures.some(l => l.id === active) : i === 0) : expand}>
        <summary><strong>{g.name}</strong><small>{g.lectures.length} videos · {timeLabel(g.lectures.reduce((s,l) => s + l.duration, 0))}</small></summary>
        {topic && <p className="cp-week-topic">{topic}</p>}
        <ol>{g.lectures.map(l => <li key={l.id}>
          <button type="button" disabled={!course.enrolled} className={course.enrolled && active === l.id ? 'selected' : ''}
            aria-current={course.enrolled && active === l.id ? 'step' : undefined} onClick={() => select(l)}>
            {l.best !== null ? <CheckCircle2 size={18}/> : <PlayCircle size={18}/>}
            <span><strong>{l.title}</strong>{l.recordingCredit && <small>Companion lecture · {l.recordingCredit.title} · {l.recordingCredit.by}</small>}<small>Video {l.number} · {videoTime(l.duration)} · {l.best === null ? l.questionCount + ' questions' : l.best + '/' + l.questionCount + ' correct'}</small></span>
          </button></li>)}</ol>
      </details>;
    })}</div>
    {course.archivedSessions?.length > 0 && <details className="cp-unit cp-archive"><summary><strong>Archived live discussions</strong></summary>
      <p className="cp-week-topic">These past Q&amp;A sessions have no in-app recording and are outside the certificate requirements.</p>
      <ul>{course.archivedSessions.map(name => <li key={name}>{name}</li>)}</ul></details>}
  </section>;
}
