const {randomUUID}=require('node:crypto');
const kinds=['Hackathon','Quiz','Olympiad'];
const scoring=[{max:1,points:100},{max:2,points:75},{max:3,points:50},{max:10,points:25},{max:null,points:10}];
const points=rank=>rank ? scoring.find(rule=>!rule.max||rank<=rule.max).points : 0;
const status=(event,now)=>now<event.starts?'Upcoming':now<event.ends?'Ongoing':'Expired';

function install(db){
  if(!db)return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS agni_events(
      id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, description TEXT NOT NULL,
      starts INTEGER NOT NULL, ends INTEGER NOT NULL, link TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agni_entries(
      event TEXT NOT NULL, learner TEXT NOT NULL, joined INTEGER NOT NULL,
      place INTEGER, award TEXT NOT NULL DEFAULT '', reviewed_by TEXT, reviewed_at INTEGER,
      PRIMARY KEY(event,learner)
    );
    CREATE INDEX IF NOT EXISTS agni_by_learner ON agni_entries(learner,event);
  `);
}
function publicRoutes(db,auth,now=Date.now){
  const router=require('express').Router();
  install(db);
  router.use((req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    if(!db)return res.status(503).json({error:'Competitions are unavailable.'});
    next();
  });
  router.get('/events',(req,res,next)=>req.headers.authorization?auth(req,res,next):next(),async(req,res)=>{
    const time=now();
    const rows=await db.prepare(`SELECT e.id,e.title,e.kind,e.description,e.starts,e.ends,
      CASE WHEN p.learner IS NOT NULL AND e.starts<=? AND e.ends>? THEN e.link ELSE '' END link,
      p.joined,p.place,p.award,(SELECT count(*) FROM agni_entries WHERE event=e.id) entrants
      FROM agni_events e LEFT JOIN agni_entries p ON e.id=p.event AND p.learner=?
      ORDER BY e.starts,e.kind,e.title`).all(time,time,req.user?.id||'');
    res.json({time,events:rows.map(e=>({...e,status:status(e,time),points:points(e.place)}))});
  });
  router.post('/events/:event/join',auth,async(req,res)=>{
    const joined=await db.transaction(async()=>{
      const event=await db.prepare('SELECT title,starts,ends FROM agni_events WHERE id=?').get(req.params.event);
      const time=now();
      if(!event || status(event,time)!=='Ongoing')return false;
      const changes=await db.prepare('INSERT OR IGNORE INTO agni_entries(event,learner,joined) VALUES(?,?,?)')
        .run(req.params.event,req.user.id,time);
      if(changes.changes)await req.activity?.(req.user.id,'Joined competition',event.title);
      return true;
    }).immediate();
    if(!joined)return res.status(409).json({error:'Registration is only open during the competition.'});
    res.json({ok:true});
  });
  router.get('/meter',auth,async(req,res)=>{
    const time=now();
    const results=await db.prepare(`SELECT p.learner,u.name,e.title,e.kind,e.id,p.place,p.award
      FROM agni_entries p JOIN agni_events e ON e.id=p.event JOIN users u ON p.learner=u.id
      WHERE p.place IS NOT NULL AND e.ends<=? ORDER BY e.ends DESC,e.id,u.name,p.learner`).all(time);
    const totals=new Map(),mine=[];
    for(const row of results){
      const {learner,name,place,award,id,title,kind}=row;
      const self=learner===req.user.id;
      const score=points(place);
      const entry=totals.get(learner)||{name,self,points:0,events:0,wins:0,awards:[]};
      entry.points+=score;
      entry.events++;
      if(place===1)entry.wins++;
      if(award)entry.awards.push(award);
      if(self)mine.push({title,kind,id,place,award,points:score});
      totals.set(learner,entry);
    }
    const rows=[...totals.values()].sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
    rows.forEach((r,i)=>{r.rank=i&&rows[i-1].points===r.points?rows[i-1].rank:i+1;});
    res.json({scoring,mine,count:rows.length,me:rows.find(r=>r.self)||null,rows:rows.slice(0,100)});
  });
  return router;
}

const clean=(value,max)=>typeof value==='string'&&value.trim().length<=max?value.trim():null;
function adminRoutes(router,db,now=Date.now){
  router.use('/agni',(req,res,next)=>{
    if(req.method!=='GET'&&(req.get('X-Admin-Action')!=='competition'||!req.is('application/json')))
      return res.status(403).json({error:'Use the competition manager.'});
    next();
  });
  router.get('/agni',async(req,res)=>{
    const rows=await db.prepare(`SELECT e.*, (SELECT count(*) FROM agni_entries WHERE event=e.id) entrants
      FROM agni_events e ORDER BY starts DESC,title`).all();
    res.json({events:rows.map(e=>({...e,status:status(e,now())}))});
  });
  router.post('/agni/events',async(req,res)=>{
    const {id,kind,starts,ends}=req.body;
    const title=clean(req.body.title,90),description=clean(req.body.description,1200),link=clean(req.body.link??'',500);
    if(!kinds.includes(kind)||!title||!description||link===null||!Number.isSafeInteger(starts)||!Number.isSafeInteger(ends)||
       starts<0||ends>8640000000000000||ends<=starts||(id!==undefined&&(typeof id!=='string'||!id)))
      return res.status(400).json({error:'Check the event details and date range.'});
    if(link){
      try{
        const url=new URL(link);
        if(url.protocol!=='https:'||url.username||url.password)throw Error();
      }catch{return res.status(400).json({error:'Provide an HTTPS competition link.'});}
    }
    const eventId=id||randomUUID();
    const args=[title,kind,description,starts,ends,link,req.admin,now(),eventId];
    const result=id?await db.prepare(`UPDATE agni_events SET title=?,kind=?,description=?,starts=?,ends=?,link=?,updated_by=?,updated_at=?
      WHERE id=? AND NOT EXISTS (SELECT 1 FROM agni_entries WHERE event=agni_events.id AND place IS NOT NULL)`).run(...args)
      :await db.prepare(`INSERT INTO agni_events(title,kind,description,starts,ends,link,updated_by,updated_at,id)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(...args);
    if(!result.changes)return res.status(409).json({error:'Event missing or locked after results were published.'});
    res.json({id:eventId});
  });
  router.get('/agni/:event/entries',async(req,res)=>{
    const rows=await db.prepare(`SELECT u.name,u.email,p.learner,p.place,p.award,p.reviewed_by FROM agni_entries p
      JOIN users u ON u.id=p.learner WHERE p.event=? ORDER BY p.place IS NULL,p.place,u.name`).all(req.params.event);
    res.json({rows});
  });
  router.post('/agni/:event/result',async(req,res)=>{
    const {learner,place}=req.body,award=clean(req.body.award??'',80);
    if(typeof learner!=='string'||award===null||(place===null?!!award:!Number.isSafeInteger(place)||place<1||place>10000000))
      return res.status(400).json({error:'Enter a positive rank. Only ranked learners can receive an award.'});
    const result=await db.prepare(`UPDATE agni_entries SET place=?,award=?,reviewed_by=?,reviewed_at=?
      WHERE event=? AND learner=? AND EXISTS(SELECT 1 FROM agni_events WHERE id=agni_entries.event AND ends<=?)`)
      .run(place,award,req.admin,now(),req.params.event,learner,now());
    if(!result.changes)return res.status(409).json({error:'Only participants in a finished competition can be ranked.'});
    res.json({points:points(place)});
  });
}
module.exports={publicRoutes,adminRoutes,scoring};
