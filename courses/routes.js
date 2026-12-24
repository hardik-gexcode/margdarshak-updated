const express = require('express');
const { randomUUID } = require('crypto');
const {certificateQR} = require('./verification');
const catalog = require('./catalog');
// Earlier short courses use the same recordings and cuts as the full catalog.
const nativeByLecture = new Map(catalog.flatMap(c => c.lectures.map(l => [l.id, l])));
const legacy = require('./legacy-catalog').map(course => ({
  ...course,
  lectures: course.lectures.map(lesson => {
    const recording = nativeByLecture.get(lesson.id);
    if (!recording) return lesson;
    const { mediaUrl, duration, clipStart, clipEnd } = recording;
    return { ...lesson, mediaUrl, duration, clipStart, clipEnd };
  }),
}));
const publicId = id => id.replace(/^nptel-(?=\d{9}$)/, '');
const matchesId = (course, id) => course.id === id || publicId(course.id) === id;

const {learnerId}=require('./learner-id');
const {topicsFor}=require('./topics');
const receipts=require('./receipts');
const syncSeconds=240;

// Keep static course material on the device. Only the newly finished lesson
// needs its questions. All grading and certificate decisions stay on the server.
function changeFor(result,lectureId,includeQuestions=false){
  const {watched,credited,correct,submitted,ended,certificateId}=result;
  const lesson=result.lectures.find(l=>l.id===lectureId);
  const progress={id:lesson.id,watched:lesson.watched,resume:lesson.resume,ended:lesson.ended,best:lesson.best};
  if(includeQuestions&&lesson.ended)progress.questions=lesson.questions;
  return {progress,watched,credited,correct,submitted,ended,certificateId};
}

function mergeRange(ranges, start, end) {
  const merged = [];
  for (const [a, b] of [...ranges, [start, end]].sort((left, right) => left[0] - right[0])) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

function describe(course, state, certificateId, detail = false) {
  const { lectures, syllabus, institute, source, ...info } = course;
  let watched = 0, credited = 0, total = 0, correct = 0, questions = 0, submitted = 0, ended = 0;
  const lessons = lectures.map(lecture => {
    const progress = state?.[lecture.id] || {};
    // Keep stored ranges and resume points in the original MP4 timeline. This
    // preserves existing learners' positions when a title card is skipped.
    const offset = lecture.clipStart || 0;
    const seconds = (progress.ranges || []).reduce((sum, [a, b]) =>
      sum + Math.max(0, Math.min(b, offset + lecture.duration) - Math.max(a, offset)), 0);
    watched += seconds;
    // Completion credit is the full runtime of each finished lecture, once.
    if (progress.ended) credited += lecture.duration;
    total += lecture.duration;
    questions += lecture.questions.length;
    correct += progress.best || 0;
    if (progress.best != null) submitted++;
    if (progress.ended) ended++;
    const lesson = {
      id: lecture.id, title: lecture.title, duration: lecture.duration, section: lecture.section ?? 0,
      watched: Math.floor(seconds), resume: Math.min(Math.max(0, (progress.resume || 0) - offset), lecture.duration), ended: !!progress.ended,
      best: progress.best ?? null, questionCount: lecture.questions.length,
    };
    if (detail && lecture.recordingCredit) lesson.recordingCredit = lecture.recordingCredit;
    if (detail && state != null) {
      lesson.mediaUrl = lecture.mediaUrl || nativeByLecture.get(lecture.id)?.mediaUrl || null;
      lesson.clipStart = offset;
      if (lecture.clipEnd) lesson.clipEnd = true;
      if (lecture.headerCrops) lesson.headerCrops = lecture.headerCrops;
    }
    if (detail && progress.ended) lesson.questions = lecture.questions.map(({ prompt, options }) => ({ prompt, options }));
    return lesson;
  });
  return {
    ...info, id: publicId(course.id), count: lectures.length, enrolled: state != null, certificateId: certificateId || null,
    watched: Math.round(watched * 1000) / 1000, credited, total, correct, questions, submitted, ended,
    ...(detail && { source, lectures: lessons, syllabus: syllabus || [{ name: course.unit, topic: course.description }] }),
  };
}

function courseRoutes(db, auth, now = Date.now, published = catalog, billing = require('./payments').payments(db, auth)) {
  db=require('../storage').storage(db);
  const router = express.Router();
  // Guests can always inspect the published syllabus, including when learner storage is offline.
  // The guest catalog is based only on files in this deployment.
  const publicCatalog=res=>res.set('Cache-Control','public, max-age=0, must-revalidate')
    .set('Vercel-CDN-Cache-Control','public, max-age=86400');
  router.get('/catalog', (req, res) => publicCatalog(res).json(published.map(c => describe(c, null, null))));
  router.get('/catalog/:id', (req, res) => {
    const course = published.find(c => matchesId(c, req.params.id));
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    publicCatalog(res).json(describe(course, null, null, true));
  });
  router.use('/courses', auth);
  router.use(['/courses', '/certificates'], (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!db) return res.status(503).json({ error: 'Course storage is unavailable. Please try again once SQLite is online.' });
    next();
  });
  router.forLearner = () => published.map(c => describe(c,null,null));
  if (!db) return router;

  db.exec(`
    CREATE TABLE IF NOT EXISTS course_enrollments (
      learner TEXT NOT NULL, course TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY(learner, course)
    );
    CREATE TABLE IF NOT EXISTS course_playback (
      learner TEXT PRIMARY KEY, token TEXT NOT NULL, course TEXT NOT NULL, lecture TEXT NOT NULL,
      position REAL NOT NULL, sampled_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS course_certificates (
      id TEXT PRIMARY KEY, learner TEXT NOT NULL, course TEXT NOT NULL,
      recipient TEXT NOT NULL, title TEXT NOT NULL, issued_at TEXT NOT NULL,
      watched INTEGER NOT NULL, total INTEGER NOT NULL, correct INTEGER NOT NULL, questions INTEGER NOT NULL,
      UNIQUE(learner, course)
    );
  `);
  db.migrate('course_enrollments',{access_type:"TEXT NOT NULL DEFAULT 'prior'",started_at:'TEXT'});
  db.migrate('course_certificates',{started_at:'TEXT',institute:'TEXT',topics:'TEXT'});
  const enrollment = db.prepare('SELECT progress, access_type, started_at FROM course_enrollments WHERE learner = ? AND course = ?');
  const fromOrders=billing.mode==='live'||billing.mode==='test';
  // Use the existing (learner,mode,status) order index without caching a
  // permission in the browser. Refunded access is rechecked on every save.
  const accessSQL=`EXISTS(SELECT 1 FROM course_orders
    WHERE learner=? AND mode=? AND status='paid' AND product IN ('all',?))`;
  const accessArgs=(user,course)=>[user.id,billing.mode,publicId(course.id)];
  const allowed=fromOrders&&db.prepare(`SELECT progress FROM course_enrollments
    WHERE learner=? AND course=? AND (access_type='prior' OR ${accessSQL})`);
  const paidEnroll=fromOrders&&db.prepare(`INSERT OR IGNORE INTO course_enrollments
    (learner,course,access_type,started_at) SELECT ?,?,'purchase',? WHERE ${accessSQL}`);
  const enroll = db.prepare('INSERT OR IGNORE INTO course_enrollments (learner, course, access_type, started_at) VALUES (?, ?, ?, ?)');
  const persist = db.prepare('UPDATE course_enrollments SET progress = ? WHERE learner = ? AND course = ?');
  const issued = db.prepare('SELECT id FROM course_certificates WHERE learner = ? AND course = ?');
  const insertCertificate = db.prepare(`INSERT OR IGNORE INTO course_certificates
    (id, learner, course, recipient, title, issued_at, watched, total, correct, questions, started_at, institute, topics)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const publicRecord = db.prepare('SELECT id, learner, course, recipient, title, issued_at, watched, total, correct, questions, started_at, topics FROM course_certificates WHERE id = ?');
  const lease = db.prepare('SELECT * FROM course_playback WHERE learner = ?');
  const startLease = db.prepare('INSERT OR REPLACE INTO course_playback (learner, token, course, lecture, position, sampled_at) VALUES (?, ?, ?, ?, ?, ?)');
  const advance = db.prepare('UPDATE course_playback SET position = ?, sampled_at = ? WHERE learner = ?');
  const release = db.prepare('DELETE FROM course_playback WHERE learner = ? AND token = ?');

  async function entitled(user,course) {
    return billing.hasAccess ? billing.hasAccess(user.id,course.id) : billing.hasPass(user.id);
  }
  async function stateFor(user,course) {
    if(allowed){
      const row=await allowed.get(user.id,course.id,...accessArgs(user,course));
      return row?JSON.parse(row.progress):null;
    }
    const record=await enrollment.get(user.id,course.id);
    return record && (record.access_type==='prior' || await entitled(user,course)) ? JSON.parse(record.progress) : null;
  }
  async function view(user,course,detail) {
    const [state,cert]=await Promise.all([stateFor(user,course),issued.get(user.id,course.id)]);
    const data=describe(course,state,cert?.id,detail);
    if(state&&detail&&fromOrders){
      data.receiptNumber=(await receipts.forProduct(db,billing.mode,user.id,publicId(course.id)))?.number||null;
    }
    return data;
  }
  async function save(user,course,state) {
    await persist.run(JSON.stringify(state),user.id,course.id);
    const result=describe(course,state,(await issued.get(user.id,course.id))?.id,true);
    if(!result.certificateId && result.ended===result.count && result.submitted===result.count &&
       result.correct*100>=result.questions*80) {
      const started=(await enrollment.get(user.id,course.id)).started_at;
      await insertCertificate.run(randomUUID(),user.id,course.id,user.name,course.title,
        new Date(now()).toISOString(),result.watched,result.total,result.correct,result.questions,
        started||null,course.institute||null,topicsFor(course));
      result.certificateId=(await issued.get(user.id,course.id)).id;
    }
    return result;
  }
  router.forLearner=async user=>{
    const [rows,certs,paid]=await Promise.all([
      db.prepare('SELECT * FROM course_enrollments WHERE learner=?').all(user.id),
      db.prepare('SELECT id,course FROM course_certificates WHERE learner=?').all(user.id),
      billing.entitlements ? billing.entitlements(user.id) : Promise.resolve(billing.hasPass(user.id)).then(yes=>new Set(yes?['all']:[])),
    ]);
    const earlier=legacy.filter(c=>!published.some(p=>p.id===c.id) && rows.some(r=>r.course===c.id));
    return [...published,...earlier].map(c=>{
      const row=rows.find(r=>r.course===c.id);
      const unlocked=row?.access_type==='prior'||paid.has('all')||paid.has(publicId(c.id));
      const data=describe(c,row&&unlocked?JSON.parse(row.progress):null,certs.find(r=>r.course===c.id)?.id);
      return {...data,unlocked};
    });
  };
  router.get('/courses',async(req,res)=>res.json(await router.forLearner(req.user)));
  router.param('course',async(req,res,next,id)=>{
    req.course=published.find(course=>matchesId(course,id));
    if(!req.course && await enrollment.get(req.user.id,id))req.course=legacy.find(course=>course.id===id);
    if(!req.course)return res.status(404).json({error:'Course not found.'});
    next();
  });
  router.get('/courses/:course',async(req,res)=>res.json(await view(req.user,req.course,true)));
  router.post('/courses/:course/enroll',async(req,res)=>{
    if(paidEnroll){
      await paidEnroll.run(req.user.id,req.course.id,new Date(now()).toISOString(),...accessArgs(req.user,req.course));
      const course=await view(req.user,req.course,true);
      if(!course.enrolled)return res.status(402).json({error:'Purchase this course or the all-course pass to enroll.'});
      return res.json(course);
    }
    if(await stateFor(req.user,req.course)===null && !await entitled(req.user,req.course))
      return res.status(402).json({error:'Purchase this course or the all-course pass to enroll.'});
    await enroll.run(req.user.id,req.course.id,'purchase',new Date(now()).toISOString());
    res.json(await view(req.user,req.course,true));
  });
  router.param('lecture', async (req, res, next, id) => {
    req.lecture = req.course.lectures.find(lecture => lecture.id === id);
    if (!req.lecture) return res.status(404).json({ error: 'Lecture not found.' });
    // /progress and /checkpoint check enrollment inside their transactions.
    next();
  });
  const base = '/courses/:course/lectures/:lecture';
  function validPosition(req, res, next) {
    const pos = req.body.position;
    if (!Number.isFinite(pos) || pos < 0 || pos > req.lecture.duration + 2) {
      return res.status(400).json({ error: 'Invalid video position.' });
    }
    req.position = Math.min(req.lecture.duration, pos);
    next();
  }
  router.post(base + '/play', validPosition, async (req, res) => {
    const state=await stateFor(req.user,req.course);
    if(!state)return res.status(403).json({error:'Enroll to start this lecture.'});
    const token = randomUUID();
    await startLease.run(req.user.id, token, req.course.id, req.lecture.id, req.position, now());
    await req.activity?.(req.user.id,'Started lecture',req.course.title+' · '+req.lecture.title);
    if(req.body.sync===2){
      const offset=req.lecture.clipStart||0;
      const ranges=(state[req.lecture.id]?.ranges||[]).map(([a,b])=>[Math.max(0,a-offset),Math.min(req.lecture.duration,b-offset)]);
      return res.json({token,syncSeconds,ranges});
    }
    res.json({ token });
  });
  const sample = db.transaction(async req => {
    const { user, course, lecture, position } = req;
    const session = await lease.get(user.id);
    if (!session || session.token !== req.body.token || session.course !== course.id || session.lecture !== lecture.id) {
      return { status: 409, error: 'Playback changed. Press play here to continue tracking.' };
    }
    const time = now();
    const elapsed = Math.max(0, (time - session.sampled_at) / 1000);
    const delta = position - session.position;
    const state = await stateFor(user, course);
    if(!state)return {status:403,error:'Course access required.'};
    const lesson = state[lecture.id] ||= { ranges: [], resume: 0 };
    const offset = lecture.clipStart || 0;
    // One active player per learner. Bound credit to elapsed server time at up
    // to 2x speed. A seek or a stale heartbeat establishes a fresh anchor.
    const expiry=req.body.sync===2?syncSeconds+30:25;
    if (session.sampled_at>0 && elapsed <= expiry && delta > 0 && delta <= elapsed * 2 + 0.6) {
      const start = Math.max(session.position, position - elapsed * 2);
      if (position > start) lesson.ranges = mergeRange(lesson.ranges, offset + start, offset + position);
    }
    lesson.resume = offset + Math.floor(position);
    if (req.body.event === 'ended' && position >= lecture.duration - 0.05) {
      if(!lesson.ended)await req.activity?.(user.id,'Finished lecture',course.title+' · '+lecture.title);
      lesson.ended = true;
      lesson.resume = 0;
    }
    if (req.body.event === 'ended') await release.run(user.id, session.token);
    else await advance.run(position, req.body.event === 'stop' ? 0 : time, user.id);
    if(req.body.sync===2&&req.body.event!=='ended'){
      // A partial watch cannot award a certificate. Avoid reading the
      // certificate or rebuilding the course and all its questions.
      await persist.run(JSON.stringify(state),user.id,course.id);
      const watched=lesson.ranges.reduce((n,[a,b])=>n+Math.max(0,Math.min(b,offset+lecture.duration)-Math.max(a,offset)),0);
      return {partial:{progress:{id:lecture.id,watched:Math.floor(watched),resume:Math.max(0,lesson.resume-offset)}}};
    }
    return { course: await save(user, course, state) };
  });
  router.post(base + '/progress', validPosition, async (req, res) => {
    if (!['tick', 'stop', 'ended'].includes(req.body.event) || typeof req.body.token !== 'string') {
      return res.status(400).json({ error: 'Invalid playback update.' });
    }
    const result = await sample.immediate(req);
    if (result.error) return res.status(result.status).json({ error: result.error });
    if(result.partial)return res.json(result.partial);
    if(req.body.sync===2)return res.json(changeFor(result.course,req.lecture.id,true));
    // Older tabs still expect the full course. End events always need it for
    // questions and any newly awarded certificate. Ordinary saves only change
    // playback counters, never the syllabus, video URLs or answer choices.
    if(req.body.compact===true && req.body.event!=='ended'){
      const {id,watched,resume}=result.course.lectures.find(l=>l.id===req.lecture.id);
      return res.json({progress:{id,watched,resume},watched:result.course.watched});
    }
    res.json(result.course);
  });
  const grade = db.transaction(async req => {
    const { user, course, lecture } = req;
    const state = await stateFor(user, course);
    const lesson = state?.[lecture.id];
    if (!lesson?.ended) return null;
    const score = lecture.questions.filter((q, i) => q.answer === req.body.answers[i]).length;
    await req.activity?.(user.id,'Submitted checkpoint',course.title+' · '+lecture.title+' · '+score+'/'+lecture.questions.length);
    lesson.best = Math.max(lesson.best ?? 0, score);
    return { score, course: await save(user, course, state) };
  });
  router.post(base + '/checkpoint', async (req, res) => {
    const { answers } = req.body;
    if (!Array.isArray(answers) || answers.length !== req.lecture.questions.length ||
        !req.lecture.questions.every((q, i) => Number.isInteger(answers[i]) && answers[i] >= 0 && answers[i] < q.options.length)) {
      return res.status(400).json({ error: 'Choose one answer for every question.' });
    }
    const result = await grade.immediate(req);
    if (!result) return res.status(403).json({ error: 'Finish the video to open its checkpoint.' });
    if(req.body.sync===2)result.course=changeFor(result.course,req.lecture.id);
    res.json(result);
  });
  // The API and QR landing page both expose only the public certificate fields.
  router.findCertificate = async certificateId => {
    const record = await publicRecord.get(certificateId);
    if (!record) return null;
    const {course:id,learner,watched,...result}=record;
    const course=[...published,...legacy].find(c=>c.id===id);
    return {...result,learnerId:learnerId(learner),courseId:publicId(id),
      topics:result.topics||(course?topicsFor(course):'')};
  };
  router.get('/certificates/:id', async (req, res) => {
    const record = await router.findCertificate(req.params.id);
    if (!record) return res.status(404).json({ error: 'No Margdarshak certificate matches this ID.' });
    res.json(record);
  });
  router.get('/certificates/:id/qr', async (req, res, next) => {
    const record = await publicRecord.get(req.params.id);
    if (!record) return res.status(404).end();
    try {
      // A printed certificate must remain verifiable across deployments and host aliases.
      const svg = await certificateQR(record.id);
      res.type('image/svg+xml').send(svg);
    } catch (error) { next(error); }
  });
  return router;
}

module.exports = { courseRoutes, describe };
