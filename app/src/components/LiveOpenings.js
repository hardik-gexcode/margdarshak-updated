import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';

export default function LiveOpenings(){
  const {api}=useAuth();
  const [feed,setFeed]=useState(null),[error,setError]=useState(''),[query,setQuery]=useState(''),[retry,setRetry]=useState(0),[limit,setLimit]=useState(12);
  useEffect(()=>{
    let active=true;
    api('/market/openings').then(data=>{if(active)setFeed(data);}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[api,retry]);
  if(error)return <div className="card" role="alert">{error} <button className="btn btn-outline btn-sm" onClick={()=>{setError('');setRetry(n=>n+1);}}>Retry</button></div>;
  if(!feed)return <p role="status">Checking employer job boards…</p>;
  const words=query.trim().toLowerCase().split(/\s+/);
  const jobs=feed.jobs.filter(j=>words.every(w=>(j.title+' '+j.company+' '+j.location).toLowerCase().includes(w)));
  return <section className="card"><h3>Open roles in India</h3><p>Checked {new Date(feed.checkedAt).toLocaleString('en-IN')} · {feed.jobs.length} listings from the available employer boards.</p>
    {feed.unavailable.length>0 && <p>Temporarily unavailable · {feed.unavailable.join(', ')}</p>}
    <label className="lbl" htmlFor="job-filter">Find a role, employer or city</label><input className="inp" id="job-filter" value={query} onChange={e=>{setQuery(e.target.value);setLimit(12);}}/>
    <ul className="live-openings">{jobs.slice(0,limit).map(j=><li key={j.id}><div><a href={j.url} target="_blank" rel="noreferrer">{j.title}</a><small>{j.company} · {j.location}</small></div>
      <Link to="/chat" state={{question:'Which Margdarshak courses could help with a '+j.title+' role?'}}>Ask mentor</Link></li>)}</ul>
    {!jobs.length && <p>No matching openings in these boards.</p>}
    {jobs.length>limit && <button className="btn btn-outline btn-sm" onClick={()=>setLimit(n=>n+12)}>Show more roles</button>}
  </section>;
}
