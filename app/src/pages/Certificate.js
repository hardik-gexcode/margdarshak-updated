import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Award, BadgeCheck, Printer } from 'lucide-react';
import { timeLabel } from '../components/CourseSyllabus';
import './courses.css';

export default function Certificate() {
  const { id } = useParams();
  const [record, setRecord] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setRecord(null); setError('');
    fetch('/api/certificates/' + encodeURIComponent(id), { signal: controller.signal })
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to verify this certificate.');
        setRecord(data);
      }).catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, [id]);
  return <main className="cp-verification"><div className="cp-verify-nav"><a href="/"><img alt="" src="/assets/logo-mark.png"/>Margdarshak</a>
    {record && <button className="cp-btn" onClick={() => window.print()}><Printer size={16}/>Print / Save PDF</button>}</div>
    {error ? <section className="cp-sheet" role="alert"><h1>Certificate could not be verified</h1><p>{error}</p></section>
    : !record ? <p role="status">Checking the certificate record…</p>
    : <article className="cp-sheet"><div className="cp-seal"><Award size={36}/></div>
      <p className="cp-label">Margdarshak Learning Studio</p><h1>Certificate of completion</h1>
      <p>Awarded to</p><h2>{record.recipient}</h2><p>for completing the Margdarshak course</p><h3>{record.title}</h3>
      <div className="cp-cert-stats"><div><strong>{Math.floor(record.correct * 100 / record.questions)}%</strong><span>Quiz score</span></div>
        <div><strong>{Math.floor(record.watched * 100 / record.total)}%</strong><span>Lecture time watched</span></div>
        <div><strong>{timeLabel(record.watched)}</strong><span>Verified watch time</span></div></div>
      <footer><div><div className="cp-verified"><BadgeCheck size={18}/> Verified by Margdarshak</div>
        <p>Issued {new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(record.issued_at))}</p>
        <small>Certificate ID<br/>{record.id}</small></div>
        <figure><img src={'/api/certificates/' + record.id + '/qr'} alt="QR code linking to this verification record" width="104" height="104"/><figcaption>Scan to verify</figcaption></figure></footer>
    </article>}
  </main>;
}
