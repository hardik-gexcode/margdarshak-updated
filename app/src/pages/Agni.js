import {useState,useEffect,useRef,useCallback} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,ArrowUpRight,CalendarDays,Check,ChevronDown,Flame,Trophy,Users,Medal,Search,X,Crown,Clock3,Award} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import AppShell from '../components/AppShell';
import SiteFooter from '../components/SiteFooter';
import './agni.css';

const states=['All','Ongoing','Upcoming','Expired'];
const when=(ms,full=false)=>new Date(ms).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata',...(full&&{hour:'numeric',minute:'2-digit'})});
const plural={Hackathon:'Hackathons',Quiz:'Quizzes',Olympiad:'Olympiads'};
const statusText=e=>e.status==='Ongoing'?'Ends ':e.status==='Upcoming'?'Starts ':'Ended ';
function Heading({meter=false}){
  return <div className="ag-heading"><div>
    <h1>{meter?<Trophy/>:<Flame fill="currentColor"/>}Agni {meter?'Meter':'Lab'}</h1>
    <p>{meter?'Track your competition results and see who leads the board.':'Find your next hackathon, quiz or olympiad.'}</p>
  </div><Link className="ag-link" to={meter?'/agni-lab':'/agni-meter'}>{meter?<Flame/>:<Trophy/>}{meter?'Agni Lab':'Agni Meter'}<ArrowRight/></Link></div>;
}
function Frame({children}){
  const {user}=useAuth();
  const body=<div className="agni">{children}</div>;
  return user?<AppShell>{body}</AppShell>:<><main className="ag-public"><nav><a className="mg-brand" href="/"><img alt="Margdarshak" src="/assets/margdarshak-brand.png"/></a>
    <div><a href="/courses">Courses</a><a className="ag-signin" href="/?auth=login&next=/agni-lab">Sign in</a></div></nav>{body}</main><SiteFooter/></>;
}
function useFeed(path){
  const {api,ready,user}=useAuth();
  const [data,setData]=useState(null),[error,setError]=useState('');
  const version=useRef(0);
  const load=useCallback(async()=>{
    const request=++version.current;
    setError('');
    try{
      const result=await api(path,{cache:'no-store'});
      const valid=path==='/agni/events' ? Array.isArray(result?.events) :
        Array.isArray(result?.rows)&&Array.isArray(result.mine)&&Array.isArray(result.scoring);
      if(!valid)throw new Error('Couldn’t load the competition data. Please try again.');
      if(version.current===request)setData(result);
    }catch(e){if(version.current===request)setError(e.message);}
  },[api,path]);
  useEffect(()=>{
    if(!ready)return;
    setData(null);load();
    window.addEventListener('focus',load);
    window.addEventListener('online',load);
    return ()=>{
      version.current++;
      window.removeEventListener('focus',load);
      window.removeEventListener('online',load);
    };
  },[ready,user?.id,load]);
  useEffect(()=>{
    if(!data?.events)return;
    const next=Math.min(...data.events.flatMap(e=>[e.starts,e.ends]).filter(t=>t>data.time));
    if(!Number.isFinite(next))return;
    const timer=setTimeout(load,Math.min(2147483647,next-data.time+200));
    return ()=>clearTimeout(timer);
  },[data,load]);
  return {data,load,error};
}
function Notice({error,load}){
  return error?<div className="ag-empty" role="alert">{error} <button onClick={load}>Retry</button></div>:<p role="status">Loading…</p>;
}

function Poster({event:e}){
  return <div className={'ag-poster '+e.kind+' '+e.status}>
    {e.status&&<span className="ag-status"><i/>{e.status}</span>}
    <span className="ag-kind">{e.kind}</span>
    <div className="ag-art" aria-hidden="true">
      <i className="ag-orbit"/><i className="ag-orbit b"/><b>✦</b><b>✦</b>
      {e.kind==='Hackathon'?<div className="ag-screen"><i/><strong>&lt;/&gt;</strong></div>
       :e.kind==='Quiz'?<div className="ag-question">?</div>
       :<div className="ag-medal"><Trophy size={42} strokeWidth={2.25}/></div>}
    </div>
  </div>;
}
function Details({event:e,load,close,user}){
  const ref=useRef();
  const {api}=useAuth();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{const el=ref.current;el.showModal();return ()=>el.close();},[]);
  async function join(){
    setBusy(true);setError('');
    try{await api('/agni/events/'+e.id+'/join',{method:'POST'});await load();}
    catch(err){setError(err.message);}finally{setBusy(false);}
  }
  return <dialog className="ag-dialog" ref={ref} onCancel={close} aria-labelledby="ag-title" onClick={ev=>{if(ev.target===ref.current)close();}}>
    <div><Poster event={e}/><button aria-label="Close details" className="ag-close" onClick={close}><X/></button>
      <div className="ag-content"><h2 id="ag-title">{e.title}</h2>
        <p className="ag-brief">{e.description}</p>
        <p><Clock3 size={16}/> {when(e.starts,true)} – {when(e.ends,true)} IST</p>
        <p><Users size={16}/>{e.entrants} joined</p>
        {e.place?<p className="ag-callout"><Medal size={18}/>Rank #{e.place} · +{e.points} points {e.award&&' · '+e.award}</p>
        :e.status==='Expired'?<p>{e.joined?'Your result has not been published yet.':'This competition has closed.'}</p>
        :e.status==='Upcoming'?<p>Registration opens when the event starts.</p>
        :e.joined?<><p className="ag-callout"><Check size={18}/>You’ve joined this competition.</p>{e.link&&<a className="ag-primary" href={e.link} target="_blank" rel="noopener noreferrer">Open competition <ArrowUpRight/></a>}</>
        :user?<><small>By joining, you agree to show your name, rank and any awards to signed-in learners when results are published.</small>
          <button className="ag-primary" disabled={busy} onClick={join}>{busy?'Joining…':'Join competition'} <ArrowRight/></button></>
        :<a className="ag-primary" href="/?auth=login&next=/agni-lab">Sign in to join <ArrowRight/></a>}
        {error&&<p role="alert">{error}</p>}
      </div></div>
  </dialog>;
}
export function AgniLab(){
  const {user}=useAuth(),{data,load,error}=useFeed('/agni/events');
  const [tab,setTab]=useState('All'),[kind,setKind]=useState(''),[query,setQuery]=useState(''),[selected,select]=useState('');
  const events=(data?.events||[]).filter(e=>(!kind||kind===e.kind)&&e.title.toLowerCase().includes(query.trim().toLowerCase()));
  const cards=events.filter(e=>tab==='All'||tab===e.status).sort((a,b)=>states.indexOf(a.status)-states.indexOf(b.status)||
    (a.status==='Expired'?b.ends-a.ends:a.status==='Ongoing'?a.ends-b.ends:a.starts-b.starts));
  const event=data?.events.find(e=>e.id===selected);
  return <Frame><Heading/>
    <div className="ag-tools">
      <div className="ag-tabs" role="group" aria-label="Competition status">{states.map(label=>
        <button key={label} aria-pressed={tab===label} onClick={()=>setTab(label)}>{label}<span>{label==='All'?events.length:events.filter(e=>e.status===label).length}</span></button>)}</div>
      <div className="ag-filters"><label><Search size={16}/><input type="search" aria-label="Search competitions" placeholder="Search events" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label><select aria-label="Competition type" value={kind} onChange={e=>setKind(e.target.value)}><option value="">All types</option>
        {Object.keys(plural).map(k=><option key={k} value={k}>{plural[k]}</option>)}</select><ChevronDown size={15}/></label></div>
    </div>
    {error||!data?<Notice error={error} load={load}/>:!data.events.length?<section className="ag-intro">
      <h2>No competitions announced yet</h2>
      <p>Check back here for dates and registration. Your published results will count toward Agni Meter.</p>
      <div className="ag-grid">{Object.entries(plural).map(([type,label])=><article className="ag-card" key={type}>
        <Poster event={{kind:type,status:''}}/><div className="ag-info"><strong>{label}</strong>
        <p>{{Hackathon:'Build a project in response to a challenge.',Quiz:'Test what you know about a subject.',Olympiad:'Work through a set of problems and compete for a rank.'}[type]}</p></div>
      </article>)}</div>
    </section>:cards.length?<div className="ag-grid">
      {cards.map(e=><button className="ag-card" key={e.id} onClick={()=>select(e.id)}>
        <Poster event={e}/><span className="ag-info">
          <strong>{e.title}</strong><span className="ag-date"><CalendarDays size={15}/>{statusText(e)}{when(e.status==='Upcoming'?e.starts:e.ends)}</span>
          <span className="ag-bottom"><span>{e.place?<><Medal size={16}/>Rank #{e.place}</>:e.joined?<><Check size={16}/>Joined</>:<><Users size={16}/>{e.entrants} joined</>}</span>
            <span>View details <ArrowRight size={16}/></span></span>
        </span></button>)}
    </div>:<div className="ag-empty">No competitions match these filters. <button onClick={()=>{setTab('All');setQuery('');setKind('');}}>Clear filters</button></div>}
    {event&&<Details event={event} user={user} load={load} close={()=>select('')}/>}
  </Frame>;
}

function Initials({name}){
  return <span className="ag-initials">{name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()}</span>;
}
export function AgniMeter(){
  const {data,load,error}=useFeed('/agni/meter'),[personal,setPersonal]=useState(false);
  const {me,mine,rows,count,scoring}=data||{};
  return <Frame><Heading meter/>
    {!data||error?<Notice error={error} load={load}/>:<>
      <div className="ag-score">
        <div><span>Your rank</span><strong>{me?'#'+me.rank:'Unranked'}</strong></div>
        <div><span>Agni points</span><strong>{me?.points||0}</strong></div>
        <div><span>Ranked events</span><strong>{mine.length}</strong></div>
        <div><span>Awards</span><strong>{me?.awards.length||0}</strong></div>
      </div>
      <details className="ag-rules"><summary>How do I climb the leaderboard?</summary>
        <p>Earn points when admins publish your rank after a competition. All your scores add up. Equal scores share a rank. Course XP counts separately.</p>
        <div>{scoring.map((s,i)=><span key={i}>{['1st','2nd','3rd','4th–10th','11th and below'][i]} <b>+{s.points}</b></span>)}</div>
        <p>Admins decide awards separately. A ranking alone doesn’t guarantee a prize.</p></details>
      <div className="ag-tabs" role="group" aria-label="Standings"><button aria-pressed={!personal} onClick={()=>setPersonal(false)}>Leaderboard <span>{count}</span></button>
        <button aria-pressed={personal} onClick={()=>setPersonal(true)}>My results <span>{mine.length}</span></button></div>
      {personal?<div className="ag-results">
        {mine.map(e=><div key={e.id}><span className="ag-place">#{e.place}</span><div><b>{e.title}</b><small>{e.kind}</small></div>
          {e.award&&<span className="ag-prize"><Award size={16}/>{e.award}</span>}<strong>+{e.points} pts</strong></div>)}
        {!mine.length&&<p className="ag-empty">Your results will appear here once an admin publishes your rank. <Link to="/agni-lab">Explore events</Link></p>}
      </div>:<>
        {rows.length>=3&&<div className="ag-podium">{[1,0,2].map(i=>{
          const r=rows[i];return <div key={i} className={'ag-top rank'+r.rank}>{r.rank===1&&<Crown className="ag-crown" size={25} fill="currentColor"/>}
            <Initials name={r.name}/><b>{r.name}{r.self?' (you)':''}</b><small>{r.points} pts{rows.some(other=>other!==r&&other.rank===r.rank)?' · Tied':''}</small><span>#{r.rank}</span></div>;
        })}</div>}
        {rows.length?<div className="ag-table"><div className="ag-row ag-head"><span>Rank</span><span>Learner</span><span>Events</span><span>Wins</span><span>Points</span></div>
          {rows.map((r,i)=><div key={i} className={'ag-row '+(r.self?'is-me':'')}><strong>#{r.rank}</strong>
            <div><Initials name={r.name}/><div><b>{r.name}{r.self?' (you)':''}</b>{r.awards.length>0&&<small><Award size={14}/>{r.awards.join(' · ')}</small>}</div></div>
            <span>{r.events}</span><span>{r.wins}</span><strong>{r.points}</strong></div>)}
          {count>rows.length&&<p>Showing the top {rows.length} of {count} learners</p>}</div>:<div className="ag-empty">Rankings appear after the first results. <Link to="/agni-lab">Find a competition</Link></div>}
      </>}
    </>}
  </Frame>;
}
