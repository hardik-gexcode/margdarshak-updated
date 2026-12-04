import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Award, BookOpen, CheckCircle2, PlayCircle, Clock3, ExternalLink, ListVideo } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AppShell from '../components/AppShell';
import CoursePlayer from '../components/CoursePlayer';
import CourseCheckpoint from '../components/CourseCheckpoint';
import './courses.css';

export function timeLabel(seconds) {
  seconds = Math.floor(seconds);
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  if (hours) return hours + 'h ' + (minutes % 60) + 'm';
  return minutes ? minutes + 'm' : seconds + 's';
}
function percent(n, d) { return d ? Math.floor(n * 100 / d) : 0; }

function Cover({ course }) {
  return <div aria-hidden="true" className={'cp-cover ' + course.id}>
    {course.id === 'algorithms-with-python' ? <div className="cp-code"><span>def</span> gcd(a, b):<br/>&nbsp; <i>while</i> b:<br/>&nbsp; &nbsp; a, b = b, a % b</div>
    : course.id === 'relational-foundations' ? <div className="cp-schema"><div><b>Students</b><small>student_id</small><small>name</small></div><i>───</i><div><b>Enrollments</b><small>student_id</small><small>course_id</small></div></div>
    : <div className="cp-code"><span>SELECT</span> name<br/><span>FROM</span> students<br/><i>ORDER BY</i> name</div>}
  </div>;
}

function Library({ courses }) {
  const [mine, setMine] = useState(false);
  const enrolled = courses.filter(c => c.enrolled);
  const visible = mine ? enrolled : courses;
  return <>
    <header className="cp-heading"><span className="cp-label"><BookOpen size={15}/> Learning studio</span>
      <h1>Course library</h1><p>Learn with NPTEL lectures, test your understanding, and earn a Margdarshak certificate.</p></header>
    <div className="cp-filters" aria-label="Filter courses">
      <button aria-pressed={!mine} onClick={() => setMine(false)}>All courses <b>{courses.length}</b></button>
      <button aria-pressed={mine} onClick={() => setMine(true)}>My courses <b>{enrolled.length}</b></button>
    </div>
    <div className="cp-grid">{visible.map(course => <article key={course.id} className="cp-card">
      <Cover course={course}/><div className="cp-card-body"><span className="cp-label">{course.subject}</span>
        <h2><Link to={'/courses/' + course.id}>{course.title}</Link></h2><p>{course.description}</p>
        <div className="cp-credit">{course.institute} · NPTEL</div>
        <div className="cp-meta"><span><ListVideo size={15}/>{course.count} lectures</span><span><Clock3 size={15}/>{timeLabel(course.total)}</span></div>
        {course.enrolled && <div className="cp-enrolled">{course.certificateId ? 'Certificate earned' : percent(course.watched, course.total) + '% watched'}</div>}
        <Link className="cp-card-link" to={'/courses/' + course.id}>{course.enrolled ? 'Open my course' : 'View course'}<ArrowRight size={16}/></Link>
      </div></article>)}</div>
    {!visible.length && <section className="cp-empty"><BookOpen size={30}/><h2>Your courses will appear here</h2><p>Choose a course from the library and enroll to save your progress.</p>
      <button className="cp-btn" onClick={() => setMine(false)}>Browse courses</button></section>}
  </>;
}

function CourseProgress({ course }) {
  const { watched, total, submitted, count, correct, questions, certificateId } = course;
  return <section className="cp-progress">
    <div className="cp-progress-title"><Award size={22}/><h2>{certificateId ? 'Certificate earned' : 'Certificate progress'}</h2></div>
    <div className="cp-meters">
      <div><span>Lecture time <b>{percent(watched, total)}%</b></span><progress max={total} value={watched}/><small>{timeLabel(watched)} of {timeLabel(total)} watched</small></div>
      <div><span>Quiz score <b>{percent(correct, questions)}%</b></span><progress max={questions} value={correct}/><small>{correct} of {questions} questions correct</small></div>
      <div><span>Checkpoints <b>{submitted}/{count}</b></span><progress max={count} value={submitted}/><small>{course.ended} of {count} lectures finished</small></div>
    </div>
    {certificateId ? <Link className="cp-btn" to={'/verify/' + certificateId}>View certificate <ArrowRight size={15}/></Link>
      : <p>Finish every lecture and checkpoint. Watch at least 80% of the total runtime and score at least 80% across the quizzes. Replays count once.</p>}
  </section>;
}

function Classroom({ initial }) {
  const { api } = useAuth();
  const [course, setCourse] = useState(initial);
  const first = initial.lectures.find(l => l.best === null) ||
    [...initial.lectures].sort((a, b) => a.watched / a.duration - b.watched / b.duration)[0];
  const [active, setActive] = useState(first.id);
  const [quiz, setQuiz] = useState(first.ended && first.best === null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lesson = course.lectures.find(l => l.id === active);
  const index = course.lectures.indexOf(lesson);
  async function enroll() {
    setBusy(true); setError('');
    try { setCourse(await api('/courses/' + course.id + '/enroll', { method: 'POST' })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function select(l) {
    setActive(l.id);
    setQuiz(l.ended && l.best === null);
  }
  return <>
    <Link className="cp-back" to="/courses"><ArrowLeft size={15}/> Course library</Link>
    <header className="cp-heading detail"><span className="cp-label">{course.subject} · {course.unit}</span>
      <h1>{course.title}</h1><p>{course.description}</p>
      <div className="cp-credit">{course.faculty} · {course.institute}</div>
      <a className="cp-source" href={course.source} target="_blank" rel="noreferrer">NPTEL syllabus <ExternalLink size={12}/></a>
    </header>
    {!course.enrolled && <div className="cp-enroll"><div><strong>{course.count} lectures · {timeLabel(course.total)}</strong>
      <p>Two questions follow each lecture. Enroll to start watching and save your progress.</p></div>
      <button className="cp-btn" onClick={enroll} disabled={busy}>{busy ? 'Enrolling…' : 'Enroll in course'}<ArrowRight size={15}/></button></div>}
    {error && <p className="cp-alert" role="alert">{error}</p>}
    <div className={'cp-classroom' + (course.enrolled ? '' : ' preview')}>
      {course.enrolled && <section className="cp-lesson"><div className="cp-lesson-head"><span className="cp-label">Lecture {index + 1} of {course.count}</span><h2>{lesson.title}</h2></div>
        {quiz && lesson.questions ? <div className="cp-paused"><BookOpen size={30}/><p>Lecture checkpoint</p></div>
          : <CoursePlayer key={lesson.id} courseId={course.id} lecture={lesson} onProgress={setCourse} onEnded={() => setQuiz(true)}/>}
        <div className="cp-lesson-footer"><span><Clock3 size={15}/>{timeLabel(lesson.watched)} of {timeLabel(lesson.duration)} watched</span>
          {lesson.ended ? <button className="cp-text-btn" onClick={() => setQuiz(true)}>{lesson.best === null ? 'Open checkpoint' : 'Retake checkpoint'}</button>
            : <small>The checkpoint opens when the video ends.</small>}</div>
      </section>}
      <section className="cp-outline"><h2>Course outline</h2><ol>{course.lectures.map((l, i) => <li key={l.id}>
        <button type="button" disabled={!course.enrolled} className={course.enrolled && active === l.id ? 'selected' : ''}
          aria-current={course.enrolled && active === l.id ? 'step' : undefined} onClick={() => select(l)}>
          {l.best !== null ? <CheckCircle2 size={18}/> : <PlayCircle size={18}/>}
          <span><strong>{i + 1}. {l.title}</strong><small>{timeLabel(l.duration)} · {l.best === null ? l.questionCount + ' questions' : l.best + '/' + l.questionCount + ' correct'}</small></span>
        </button></li>)}</ol></section>
    </div>
    <CourseProgress course={course}/>
    {quiz && lesson.questions && <CourseCheckpoint key={lesson.id} courseId={course.id} lecture={lesson} onProgress={setCourse}
      onClose={() => setQuiz(false)} onNext={index + 1 < course.count ? () => select(course.lectures[index + 1]) : null}/>}
  </>;
}

function CourseContent({ courseId }) {
  const { api } = useAuth();
  const [data, setData] = useState(null), [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    api(courseId ? '/courses/' + encodeURIComponent(courseId) : '/courses')
      .then(d => { if (active) setData(d); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, courseId, retry]);
  if (error) return <div className="cp-empty" role="alert"><h2>Unable to open courses</h2><p>{error}</p><div className="cp-buttons">
    <button className="cp-btn" onClick={() => { setError(''); setRetry(r => r + 1); }}>Retry</button>
    <Link className="cp-back" to="/courses">Course library</Link></div></div>;
  if (!data) return <p role="status">Loading courses…</p>;
  return courseId ? <Classroom initial={data}/> : <Library courses={data}/>;
}

export default function Courses() {
  const { courseId } = useParams();
  return <AppShell><div className="cp"><CourseContent key={courseId || 'library'} courseId={courseId}/></div></AppShell>;
}
