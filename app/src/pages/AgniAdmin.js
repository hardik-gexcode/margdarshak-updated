import {useEffect,useState} from 'react';
import {Flame,Plus,Check} from 'lucide-react';
import './agni-admin.css';

const ist=ms=>ms?new Date(ms+19800000).toISOString().slice(0,16):'';
const stamp=value=>Date.parse(value+':00+05:30');
function Editor({event,save,busy}){
  return <form className="aga-edit" onSubmit={e=>{
    e.preventDefault();
    const values=Object.fromEntries(new FormData(e.currentTarget));
    save({id:event.id,...values,starts:stamp(values.starts),ends:stamp(values.ends)});
  }}>
    <label>Title<input required name="title" defaultValue={event.title} maxLength={90}/></label>
    <label>Type<select name="kind" defaultValue={event.kind}><option>Hackathon</option><option>Quiz</option><option>Olympiad</option></select></label>
    <label>Starts (IST)<input name="starts" type="datetime-local" required defaultValue={ist(event.starts)}/></label>
    <label>Ends (IST)<input name="ends" type="datetime-local" required defaultValue={ist(event.ends)}/></label>
    <label>Competition link (optional)<input name="link" type="url" placeholder="https://" defaultValue={event.link} maxLength={500}/></label>
    <label>Instructions and eligibility<textarea required name="description" rows={4} maxLength={1200} defaultValue={event.description}/></label>
    <div><button className="primary" disabled={busy}>{event.id?'Save changes':'Publish event'}</button></div>
  </form>;
}
function Result({entry,save,busy}){
  return <form className="aga-result" onSubmit={e=>{
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    save({learner:entry.learner,place:Number(fields.get('rank')),award:fields.get('award')});
  }}>
    <div><b>{entry.name}</b><small>{entry.email}</small>{entry.reviewed_by&&<small>Last updated by {entry.reviewed_by}</small>}</div>
    <label>Rank<input type="number" required name="rank" min="1" max="10000000" defaultValue={entry.place||''}/></label>
    <label>Award (optional)<input name="award" maxLength={80} placeholder="e.g. Best prototype" defaultValue={entry.award}/></label>
    <button disabled={busy}><Check size={14}/> {entry.place?'Update':'Publish'}</button>
    {entry.place&&<button disabled={busy} type="button" onClick={()=>{
      if(window.confirm('Remove this rank and award from the leaderboard?'))save({learner:entry.learner,place:null,award:''});
    }}>Clear</button>}
  </form>;
}
function Manager({api,onError}){
  const [events,setEvents]=useState([]),[selected,select]=useState(''),[entries,setEntries]=useState(null);
  const [editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [refresh,reload]=useState(0);
  const active=events.find(e=>e.id===selected);
  useEffect(()=>{
    let current=true;
    api('agni').then(r=>{if(current)setEvents(r.events);}).catch(err=>{if(current)onError(err);});
    return ()=>{current=false;};
  },[api,onError,refresh]);
  useEffect(()=>{
    if(!selected)return;
    let current=true;
    api('agni/'+selected+'/entries').then(r=>{if(current)setEntries(r.rows);}).catch(err=>{if(current)onError(err);});
    return ()=>{current=false;};
  },[api,onError,selected,refresh]);
  function choose(id){select(id);setEditing(false);setEntries(null);setMessage('');setError('');}
  async function send(path,body){
    setError('');setBusy(true);setMessage('');
    try{
      const result=await api('agni/'+path,body);
      if(result.id){choose(result.id);setMessage('Event saved in Agni Lab.');}
      else setMessage(body.place?'Published to Agni Meter · '+result.points+' points':'Result cleared.');
      reload(n=>n+1);
    }catch(err){if(err.status===401)onError(err);else setError(err.message);}
    finally{setBusy(false);}
  }
  const finished=active?.status==='Expired';
  return <div className="aga">
    <div className="aga-controls">
      <select aria-label="Manage competition" disabled={busy} value={selected} onChange={e=>choose(e.target.value)}>
        <option value="">Select a competition</option>
        {events.map(e=><option value={e.id} key={e.id}>{e.status} · {e.title} ({e.entrants})</option>)}
      </select>
      <button disabled={busy} onClick={()=>{choose('');setEditing(true);}}><Plus size={16}/> New event</button>
      {active&&entries&&!entries.some(p=>p.place)&&!editing&&<button disabled={busy} onClick={()=>setEditing(true)}>Edit event</button>}
      {editing&&<button disabled={busy} onClick={()=>setEditing(false)}>Cancel</button>}
    </div>
    {message&&<p role="status">{message}</p>}{error&&<p role="alert" className="adm-error">{error}</p>}
    {editing?<Editor key={selected} event={active||{}} busy={busy} save={body=>send('events',body)}/>:
      active&&<><h3>{active.title}</h3><small>{finished?'Publish each participant’s rank. Leave the award blank to withhold or remove it.':'Results unlock when the competition ends.'}</small>
      {!entries?<p>Loading participants…</p>:entries.length?entries.map(p=>finished?
        <Result key={JSON.stringify([p.learner,p.place,p.award])} entry={p} busy={busy} save={body=>send(active.id+'/result',body)}/>:
        <p key={p.learner}>{p.name} · {p.email}</p>):<p>No participants yet.</p>}</>}
  </div>;
}
export default function AgniAdmin(props){
  const [open,setOpen]=useState(false);
  return <section className="adm-panel aga-panel"><button className="plain" aria-expanded={open} onClick={()=>setOpen(!open)}>
    <Flame size={18}/>Agni Lab · Competitions, rankings and awards <span>{open?'−':'+'}</span></button>
    {open&&<Manager {...props}/>}</section>;
}
