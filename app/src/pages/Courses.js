import toast from 'react-hot-toast';
import SiteFooter from '../components/SiteFooter';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Award, BookOpen, Clock3, Code2, Database, TrendingUp, Braces, ExternalLink, ListVideo } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AppShell from '../components/AppShell';
import CoursePass from '../components/CoursePass';
import {LearnerReceipts,ReceiptDownload} from '../components/Receipts';
import CoursePlayer from '../components/CoursePlayer';
import CourseCheckpoint from '../components/CourseCheckpoint';
import './courses.css';

import CourseSyllabus, { timeLabel } from '../components/CourseSyllabus';

const coverIcons = { Finance: TrendingUp, Programming: Code2, Databases: Database, 'Data science': Braces };

function percent(n, d) { return d ? Math.floor(n * 100 / d) : 0; }

function Library({ courses, user }) {
  const [params, setParams] = useSearchParams();
  const [mine, setMine] = useState(false);
  const subject = params.get('subject') || '', pace = params.get('pace') || '';
  const published = courses.filter(c => c.weeks), enrolled = courses.filter(c => c.enrolled);
  const visible = (mine ? enrolled : published).filter(c =>
    (!subject || c.subject === subject) && (!pace || (pace === '6' ? !!c.weeks : String(c.weeks) === pace)));
  function filter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  }
  const subjects = [...new Set(published.map(c => c.subject))].sort();
  return <>
    <header className="cp-heading"><span className="cp-label"><BookOpen size={15}/> Vocational Skill Development Courses</span>
      <h1>Explore Courses</h1><p>{user ? 'Choose a full course or resume one from My courses.' : 'Browse the full syllabus and video list. Sign in when you’re ready to enroll.'}</p>
      <div className="cp-library-stats"><strong>{published.length} full courses</strong><span>{published.reduce((s,c) => s + c.count, 0)} lectures</span>
        <span>{timeLabel(published.reduce((s,c) => s + c.total, 0))} of video</span></div>
    </header>
    {user ? <CoursePass/> : <div className="cp-enroll"><div><strong>₹99 per course · ₹599 for all nine</strong><p>Includes quizzes and a certificate for each course you complete.</p></div>
      <a className="cp-btn" href="/?auth=login&next=%2Fcourses">Sign in for course access</a></div>}
    <div className="cp-filters" aria-label="Filter courses">
      {user && <><button aria-pressed={!mine} onClick={() => setMine(false)}>All courses <b>{published.length}</b></button>
        <button aria-pressed={mine} onClick={() => setMine(true)}>My courses <b>{enrolled.length}</b></button></>}
      <label>Subject <select aria-label="Subject" value={subject} onChange={e => filter('subject', e.target.value)}><option value="">All subjects</option>
        {subjects.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Schedule <select aria-label="Schedule" value={pace} onChange={e => filter('pace',e.target.value)}><option value="">All schedules</option>
        <option value="4">4 weeks · syllabus</option><option value="6">6 weeks · study plan</option><option value="8">8 weeks · syllabus</option><option value="12">12 weeks · syllabus</option></select></label>
    </div>
    <div className="cp-grid">{visible.map(course => {
      const CoverIcon = coverIcons[course.subject] || BookOpen;
      const useStudyPlan = pace === '6' || (!pace && course.studyWeeks === 6);
      const url = '/courses/' + course.id + (useStudyPlan ? '?pace=6' : '');
      return <article key={course.id} className="cp-card">
        <div className={'cp-photo cp-' + course.subject.toLowerCase().replace(/ /g, '-')}>
          <CoverIcon className="cp-cover-icon" aria-hidden="true" strokeWidth={1.15}/>
          <span>{course.weeks ? (useStudyPlan ? '6-week study plan' : course.weeks + '-week course') : course.unit}</span>
        </div><div className="cp-card-body"><span className="cp-label">{course.subject}</span>
          <h2><Link reloadDocument={!user} to={url}>{course.title}</Link></h2><p>{course.description}</p>
          <div className="cp-credit">Vocational course{useStudyPlan && course.weeks ? ' · ' + course.weeks + '-week syllabus' : ''}</div>
          <div className="cp-meta"><span><ListVideo size={15}/>{course.count} lectures</span><span><Clock3 size={15}/>{timeLabel(course.total)}</span></div>
          {course.enrolled && <div className="cp-enrolled">{course.certificateId ? 'Certificate earned' : percent(course.credited, course.total) + '% completed'}</div>}
          <Link reloadDocument={!user} className="cp-card-link" to={url}>{course.enrolled ? 'Open my course' : course.unlocked ? 'Enroll in course' : 'View syllabus · ₹99'}<ArrowRight size={16}/></Link>
        </div></article>;
    })}</div>
    {!visible.length && <section className="cp-empty"><h2>{mine && !enrolled.length ? 'Your courses will appear here' : 'No courses match these filters'}</h2>
      <button className="cp-btn" onClick={() => { setMine(false); setParams({}); }}>Browse all courses</button></section>}
  </>;
}

function CourseProgress({ course }) {
  const { credited, total, submitted, count, correct, questions, certificateId } = course;
  return <section className="cp-progress">
    <div className="cp-progress-title"><Award size={22}/><h2>{certificateId ? 'Certificate earned' : 'Certificate progress'}</h2></div>
    <div className="cp-meters">
      <div><span>Course hours <b>{percent(credited, total)}%</b></span><progress max={total} value={credited}/><small>{timeLabel(credited)} of {timeLabel(total)} completed</small></div>
      <div><span>Quiz score <b>{percent(correct, questions)}%</b></span><progress max={questions} value={correct}/><small>{correct} of {questions} questions correct</small></div>
      <div><span>Checkpoints <b>{submitted}/{count}</b></span><progress max={count} value={submitted}/><small>{course.ended} of {count} lectures finished</small></div>
    </div>
    {certificateId ? <Link reloadDocument className="cp-btn" to={'/verify/' + certificateId}>View certificate <ArrowRight size={15}/></Link>
      : <p>Reach the end of each lecture, submit every checkpoint and score at least 80% overall. Each completed lecture counts once for its full duration.</p>}
  </section>;
}

function Classroom({ initial }) {
  const { api, user, updateUser } = useAuth();
  const [params] = useSearchParams();
  const [course, setCourse] = useState(initial);
  const first = initial.lectures.find(l => l.best === null) ||
    [...initial.lectures].sort((a, b) => a.watched / a.duration - b.watched / b.duration)[0];
  const [active, setActive] = useState(first.id);
  const [quiz, setQuiz] = useState(first.ended && first.best === null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lesson = course.lectures.find(l => l.id === active);
  const index = course.lectures.indexOf(lesson);
  async function onCourseChange(next) {
    if (next.progress) {
      const {progress, ...totals} = next;
      setCourse(previous => ({
        ...previous, ...totals,
        lectures: previous.lectures.map(l => l.id === progress.id ? {...l, ...progress} : l),
      }));
    } else setCourse(next);
    if ((!course.enrolled && next.enrolled) || (!course.certificateId && next.certificateId)) {
      try {
        const fresh=await api('/me');
        if(fresh.id===user.id){
          updateUser(fresh);
          const added=fresh.xp-user.xp;
          if(added>0)toast.success((next.certificateId?'Certificate earned':'Course enrollment')+' · +'+added+' XP');
        }
      } catch { /* The next profile load will pick up the server award. */ }
    }
  }
  async function enroll() {
    setBusy(true); setError('');
    try { await onCourseChange(await api('/courses/' + course.id + '/enroll', { method: 'POST' })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function select(l) {
    setActive(l.id);
    setQuiz(l.ended && l.best === null);
  }
  return <>
    <Link reloadDocument={!user} className="cp-back" to="/courses"><ArrowLeft size={15}/> Explore Courses</Link>
    <header className="cp-heading detail"><span className="cp-label">{course.subject} · {course.weeks ? course.weeks + '-week syllabus' : course.unit}</span>
      <h1>{course.title}</h1><p>{course.description}</p>
      <div className="cp-credit">Vocational skill development course</div>
      <details className="cp-credits"><summary>Recording credits</summary>
      <a className="cp-source" href={course.source} target="_blank" rel="noreferrer">Original recording and credits <ExternalLink size={12}/></a>
      <small className="cp-attribution">{course.faculty} · CC BY-NC-SA</small></details>
    </header>
    {!course.enrolled && (user ? <CoursePass course={course} onAccess={enroll} enrolling={busy}/> : <div className="cp-enroll">
      <div><strong>₹99 per course · ₹599 for all nine</strong><p>This course has {course.count} lectures and {timeLabel(course.total)} of video.</p></div>
      <a className="cp-btn" href={'/?auth=login&next='+encodeURIComponent('/courses/'+course.id+(params.get('pace')==='6'?'?pace=6':''))}>Sign in to enroll <ArrowRight size={15}/></a></div>)}
    {course.enrolled&&user&&(course.receiptNumber===undefined
      ? <LearnerReceipts product={course.id}/>
      : course.receiptNumber&&<ReceiptDownload number={course.receiptNumber}/>)}
    {error && <p className="cp-alert" role="alert">{error}</p>}
    <div className={'cp-classroom' + (course.enrolled ? '' : ' preview')}>
      {course.enrolled && <section className="cp-lesson"><div className="cp-lesson-head"><span className="cp-label">Lecture {index + 1} of {course.count}</span><h2>{lesson.title}</h2>
          {lesson.recordingCredit && <p>Companion lecture · <a href={lesson.recordingCredit.source} target="_blank" rel="noreferrer">{lesson.recordingCredit.title}</a> · {lesson.recordingCredit.by}</p>}</div>
        {quiz && lesson.questions ? <div className="cp-paused"><BookOpen size={30}/><p>Lecture checkpoint</p></div>
          : <CoursePlayer key={lesson.id} courseId={course.id} lecture={lesson} onProgress={onCourseChange} onEnded={() => setQuiz(true)}/>}
        <div className="cp-lesson-footer"><span><Clock3 size={15}/>{lesson.ended ? timeLabel(lesson.duration)+' completed' : timeLabel(lesson.watched)+' of '+timeLabel(lesson.duration)+' played'}</span>
          {lesson.ended ? <button className="cp-text-btn" onClick={() => setQuiz(true)}>{lesson.best === null ? 'Open checkpoint' : 'Retake checkpoint'}</button>
            : <small>The checkpoint opens when the video ends.</small>}</div>
      </section>}
      <CourseSyllabus course={course} active={active} select={select}/>
    </div>
    {course.enrolled && <CourseProgress course={course}/>}
    {quiz && lesson.questions && <CourseCheckpoint key={lesson.id} courseId={course.id} lecture={lesson} onProgress={onCourseChange}
      onClose={() => setQuiz(false)} onNext={index + 1 < course.count ? () => select(course.lectures[index + 1]) : null}/>}
  </>;
}

function CourseContent({ courseId }) {
  const { api, user } = useAuth();
  const [data, setData] = useState(null), [error, setError] = useState('');
  const signedIn=!!user;
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const base = signedIn ? '/courses' : '/catalog';
    api(courseId ? base + '/' + encodeURIComponent(courseId) : base)
      .then(d => { if (active) setData(d); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, courseId, retry, signedIn]);
  if (error) return <div className="cp-empty" role="alert"><h2>Unable to open courses</h2><p>{error}</p><div className="cp-buttons">
    <button className="cp-btn" onClick={() => { setError(''); setRetry(r => r + 1); }}>Retry</button>
    <Link className="cp-back" to="/courses">Course library</Link></div></div>;
  if (!data) return <p role="status">Loading courses…</p>;
  return courseId ? <Classroom initial={data}/> : <Library courses={data} user={user}/>;
}

export default function Courses() {
  const { courseId } = useParams();
  const { search } = useLocation();
  const { user, ready } = useAuth();
  if (/^nptel-\d{9}$/.test(courseId)) return <Navigate replace to={'/courses/' + courseId.slice(6) + search}/>;
  if (!ready) return <p role="status">Loading courses…</p>;
  const content = <div className="cp"><CourseContent key={(user?.id || 'guest') + (courseId || 'library')} courseId={courseId}/></div>;
  if (user) return <AppShell>{content}</AppShell>;
  return <><main className="cp-public"><nav className="cp-public-nav"><a className="mg-brand" href="/"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"/></a>
    <a href={'/?auth=login&next=' + encodeURIComponent('/courses' + (courseId ? '/' + courseId : ''))}>Sign in</a></nav>{content}</main><SiteFooter/></>;
}
