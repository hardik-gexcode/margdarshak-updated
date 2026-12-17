import SiteFooter from '../components/SiteFooter';
import {useEffect,useState} from 'react';
import {useParams} from 'react-router-dom';
import {BadgeCheck,Printer} from 'lucide-react';
import {timeLabel} from '../components/CourseSyllabus';
import './courses.css';
import './certificate.css';

const institutes={
  'IIT Madras':'madras',
  'IIT Kharagpur':'kharagpur',
  'IIT Kanpur':'kanpur',
  'Chennai Mathematical Institute':'cmi',
};
const formatDate=iso=>new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(iso));

function Waves(){
  return <svg className="award-waves" viewBox="0 0 1580 370" preserveAspectRatio="none" aria-hidden="true" fill="none">
    <path d="M-15 349 C 150 41 344 370 598 241 S 872 45 1105 131 C 1285 185 1433 306 1590 273" stroke="#eca405" strokeWidth="9"/>
    {Array.from({length:34},(_,i)=>{
      const t=i/33, swell=Math.sin(Math.PI*t);
      return <path key={i} stroke={i%2?'#327bc6':'#1e6ca9'} strokeWidth={1.2+3.8*(1-t)} opacity={.85-.45*t}
        d={['M',-10,180+151*t,
          'C',138+62*t,4+400*t,339,282-103*swell,546,236+18*t,
          'C',670,209+100*t+58*swell,751,-2+334*t,901,55+250*t,
          'C',1051,112+157*t,1166,161+89*t+62*swell,1320,246-105*t+72*swell,
          'C',1440,313-197*t+72*swell,1510,346-234*t,1590,324-52*t].join(' ')}/>;
    })}
  </svg>;
}

function Award({record}){
  const logo=institutes[record.institute];
  const name=record.recipient.trim();
  const day=formatDate(record.issued_at);
  return <article className="award" aria-label="Certificate of Achievement">
    <div className="award-brand mg-brand"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"/></div>
    {record.institute && <div className="award-host">
      {logo && <span className={'host-logo '+logo}><img src={'/assets/institutes/'+logo+'.png'} alt=""/></span>}
      <div><span>Lecture source</span><strong>{record.institute}</strong></div>
    </div>}
    <div className="award-copy">
      <h1>Certificate of Achievement</h1>
      <p>This certificate is proudly presented to</p>
      <h2 dir="auto" style={{fontSize:Math.max(1.35,Math.min(3.65,112/name.length))+'cqw'}}>{name}</h2>
      <p>for successfully completing <strong>{record.title}</strong>{record.topics?' covering':'.'}</p>
      {record.topics && <p className="award-topics">{record.topics}</p>}
    </div>
    <footer className="award-foot">
      <div className="award-issuer"><div>Margdarshak</div><strong>Issued by Margdarshak</strong>
        <p>Course duration · {timeLabel(record.total)}</p>
        <p>Learner ID · {record.learnerId}</p>
        <p>Checkpoint score · {Math.floor(record.correct*100/record.questions)}%</p>
      </div>
      <img className="award-qr" src={'/api/certificates/'+record.id+'/qr'} alt="Scan to verify this certificate on Margdarshak"/>
      <div className="award-dates">
        {record.started_at && <p>Start date · {formatDate(record.started_at)}</p>}
        <p>End date · {day}</p>
        <p className="award-issue">Issued · {day}</p>
        <p>Certificate ID</p><span>{record.id}</span>
      </div>
    </footer>
    <Waves/>
  </article>;
}

export default function Certificate(){
  const {id}=useParams();
  const [expanded,setExpanded]=useState(false);
  const [record,setRecord]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setExpanded(false);setRecord(null);setError('');
    fetch('/api/certificates/'+encodeURIComponent(id),{signal:controller.signal})
      .then(async res=>{
        const data=await res.json();
        if(!res.ok)throw Error(data.error || 'Unable to verify this certificate.');
        setRecord(data);
      }).catch(e=>{if(e.name!=='AbortError')setError(e.message);});
    return ()=>controller.abort();
  },[id]);
  return <><main className="cp-verification">
    <div className="cp-verify-nav">
      <a className="mg-brand" href="/"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"/></a>
      {record && <><span className="verified"><BadgeCheck size={19}/> Verified by Margdarshak</span>
        <button className="cp-btn" onClick={()=>window.print()}><Printer size={16}/>Print / Save PDF</button></>}
    </div>
    {error ? <section className="cp-empty" role="alert"><h1>Certificate could not be verified</h1><p>{error}</p></section>
      : !record ? <p role="status">Checking the certificate record…</p>
      : <><section className="verify-summary">
        <BadgeCheck size={33} aria-hidden="true"/><h1>Course completion verified</h1>
        <p>Issued by Margdarshak</p>
        <dl>{[['Learner',record.recipient],['Learner ID',record.learnerId],['Course',record.title],
          ['Course ID',record.courseId],['Completed',formatDate(record.issued_at)],['Quiz score',Math.floor(record.correct*100/record.questions)+'%'],
          ['Certificate ID',record.id]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <button className="cp-btn" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}>{expanded?'Hide full certificate':'View full certificate'}</button>
      </section><div className={expanded?'verify-full':'verify-collapsed'}><Award record={record}/></div><p className="award-caption">Margdarshak issued this certificate. The institution shown is the source of the lectures.</p></>}
  </main><SiteFooter/></>;
}
