import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ClipboardCheck, MapPinned, UsersRound } from 'lucide-react';
import './courses.css';

async function adminApi(path, body) {
  const response = await fetch('/api/admin/' + path, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin',
    ...(body && { headers: {'Content-Type':'application/json'}, body:JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), {status:response.status});
  return data;
}
export default function District() {
  const [data,setData] = useState(null), [busy,setBusy] = useState(true), [error,setError] = useState('');
  const [login,setLogin] = useState(''), [password,setPassword] = useState('');
  useEffect(() => {
    let active = true;
    adminApi('overview').then(d=>{if(active)setData(d);}).catch(e=>{if(active && e.status!==401)setError(e.message);})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[]);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await adminApi('login',{login,password}); setPassword(''); setData(await adminApi('overview')); }
    catch(e){setError(e.message);} finally {setBusy(false);}
  }
  async function logout() {
    try {await adminApi('logout',{}); setData(null); setError('');} catch(e){setError(e.message);}
  }
  return <main className="cp-public"><nav className="cp-public-nav"><a href="/">Margdarshak</a>
    {data && <button className="cp-text-btn" onClick={logout}>Sign out</button>}</nav>
    <div className="cp"><h1>{data ? 'Learner overview' : 'Admin sign-in'}</h1>
    {error && <p role="alert" className="cp-alert">{error}</p>}
    {data ? <><div className="officer-grid">{[
      ['Learners',data.totalLearners,UsersRound], ['Skill scans',data.scansCompleted,ClipboardCheck],
      ['Roadmaps',data.roadmapsCreated,BarChart3], ['Cities',data.activeCities,MapPinned],
    ].map(([name,value,Icon])=><article className="officer-stat" key={name}><Icon size={18}/><strong>{value}</strong><p>{name}</p></article>)}</div>
      <section className="goals-panel"><h2>Top learner goals</h2>{data.topGoals.length ? <ul>{data.topGoals.map(g=><li key={g.goal}>{g.goal} · {g.learners}</li>)}</ul> : <p>No goals recorded yet.</p>}</section></>
    : <form className="cp-admin-form" onSubmit={submit}><label>Admin login ID<input required autoComplete="username" value={login} onChange={e=>setLogin(e.target.value)}/></label>
      <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <button disabled={busy} className="cp-btn">Sign in</button><Link to="/courses">Explore courses</Link></form>}</div></main>;
}
