import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function CourseCheckpoint({ courseId, lecture, onProgress, onClose, onNext }) {
  const { api } = useAuth();
  const dialog = useRef(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [certificate,setCertificate] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const data = await api('/courses/' + courseId + '/lectures/' + lecture.id + '/checkpoint', {
        method: 'POST', body: { sync: 2, answers: lecture.questions.map((_, i) => answers[i]) },
      });
      onProgress(data.course);
      setCertificate(data.course.certificateId);
      setResult(data.score);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <dialog className="cp-dialog" ref={dialog} aria-labelledby="checkpoint-name"
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <header><div><span className="cp-label">Lecture checkpoint</span><h2 id="checkpoint-name">{lecture.title}</h2></div>
      <button type="button" className="cp-icon" aria-label="Close checkpoint" onClick={onClose} disabled={busy}><X size={20}/></button></header>
    {result === null ? <form onSubmit={submit}>
      {lecture.questions.map((q, i) => <fieldset key={q.prompt} disabled={busy}>
        <legend>{i + 1}. {q.prompt}</legend>
        {q.options.map((option, j) => <label key={option}><input type="radio" required name={'question-' + i}
          checked={answers[i] === j} onChange={() => setAnswers(a => ({ ...a, [i]: j }))}/>{option}</label>)}
      </fieldset>)}
      {error && <p className="cp-alert" role="alert">{error}</p>}
      <button className="cp-btn" disabled={busy}>{busy ? 'Saving…' : 'Submit answers'}</button>
    </form> : <div className="cp-result" role="status"><CheckCircle2 size={34}/><h3>{result} of {lecture.questionCount} correct</h3>
      <p>Your best attempt counts toward your course score.</p>
      <div className="cp-buttons">{certificate && <Link reloadDocument className="cp-btn" to={'/verify/'+certificate}>View your certificate</Link>}<button className={certificate ? 'cp-btn secondary' : 'cp-btn'} onClick={onNext || onClose}>{onNext ? 'Next lecture' : 'Back to course'}</button>
      {result < lecture.questionCount && <button className="cp-btn secondary" onClick={() => { setResult(null); setAnswers({}); }}>Try again</button>}</div>
    </div>}
  </dialog>;
}
