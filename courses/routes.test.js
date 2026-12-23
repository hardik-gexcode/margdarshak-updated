const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Database = require('better-sqlite3');
const { courseRoutes } = require('./routes');
const catalog = require('./legacy-catalog');

async function fixture(t, course = catalog[0], published = catalog) {
  const db = new Database(':memory:');
  let now = 100000;
  const app = express();
  app.use(express.json());
  app.use('/api', courseRoutes(db, (req, res, next) => {
    const id = req.get('authorization');
    if (!id) return res.sendStatus(401);
    req.user = { id, name: 'Example Learner' };
    next();
  }, () => now, published, {hasPass: () => true}));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function api(path, body, user = 'first') {
    const headers = { 'Content-Type': 'application/json' };
    if (user) headers.authorization = user;
    const response = await fetch(origin + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(body),
    });
    const type = response.headers.get('content-type') || '';
    return { status: response.status, data: type.includes('json') ? await response.json() : await response.text() };
  }
  const base = '/courses/' + course.id;
  const route = lecture => base + '/lectures/' + lecture.id;
  async function play(lecture, position) {
    const { status, data } = await api(route(lecture) + '/play', { position });
    assert.equal(status, 200); return data.token;
  }
  async function progress(lecture, token, position, elapsed, event = 'tick', compact) {
    now += Math.round(elapsed * 1000);
    return api(route(lecture) + '/progress', { token, position, event, compact });
  }
  async function watchEnd(lecture, seconds) {
    let position = lecture.duration - seconds;
    const token = await play(lecture, position);
    while (position < lecture.duration) {
      const delta = Math.min(20, lecture.duration - position);
      position += delta;
      const { status } = await progress(lecture, token, position, delta, position === lecture.duration ? 'ended' : 'tick');
      assert.equal(status, 200);
    }
  }
  return { api, base, route, play, progress, watchEnd };
}

test('sign-in, enrollment, lecture allowlist, and server-side quiz permissions', async t => {
  const { api, base, route } = await fixture(t);
  const lesson = catalog[0].lectures[0];
  assert.equal((await api('/courses', undefined, '')).status, 401);
  assert.equal((await api(route(lesson) + '/play', { position: 0 })).status, 403);
  assert.equal((await api(base + '/enroll', {})).data.enrolled, true);
  assert.equal((await api(base + '/enroll', {})).data.enrolled, true);
  assert.equal((await api(base, undefined, 'second')).data.enrolled, false);
  assert.equal((await api(base + '/lectures/unknown/play', { position: 0 })).status, 404);
  assert.equal((await api(route(lesson) + '/play', { position: -1 })).status, 400);
  assert.equal((await api(route(lesson) + '/checkpoint', { answers: [0, 1] })).status, 403);
  assert.equal((await api(route(lesson) + '/checkpoint', { answers: [false] })).status, 400);
  assert.equal((await api(base)).data.lectures[0].questions, undefined);
  assert.equal((await api('/certificates/unknown', undefined, '')).status, 404);
});

test('compact updates retain watch time, resume and full end-of-lecture checkpoints',async t=>{
  const course=require('./catalog')[0],lesson=course.lectures[0];
  const {api,base,play,progress}=await fixture(t,course,[course]);
  const full=(await api(base+'/enroll',{})).data;
  const token=await play(lesson,0);
  const tick=await progress(lesson,token,5,5,'tick',true);
  assert.deepEqual(tick.data,{watched:5,progress:{id:lesson.id,watched:5,resume:5}});
  assert.ok(JSON.stringify(tick.data).length*100 < JSON.stringify(full).length);
  const stop=await progress(lesson,token,9,4,'stop',true);
  assert.equal(stop.data.progress.resume,9);
  const saved=(await api(base)).data.lectures[0];
  assert.equal(saved.resume,9);
  assert.equal(saved.watched,9);
  const next=await play(lesson,9);
  const legacy=await progress(lesson,next,10,1);
  assert.equal(legacy.data.lectures.length,course.lectures.length);
  const end=await progress(lesson,next,lesson.duration,1,'ended',true);
  assert.equal(end.data.lectures[0].ended,true);
  assert.equal(end.data.lectures[0].questions.length,lesson.questions.length);
  assert.equal(end.data.watched,10);
});

test('only unique observed intervals count, with one player across courses', async t => {
  const { api, base, play, progress } = await fixture(t);
  const lesson = catalog[0].lectures[0];
  await api(base + '/enroll', {});
  const token = await play(lesson, 0);
  assert.equal((await progress(lesson, token, 10, 10)).data.watched, 10);
  assert.equal((await progress(lesson, token, 300, 1)).data.watched, 10);
  assert.equal((await progress(lesson, token, 307, 7)).data.watched, 17);
  assert.equal((await progress(lesson, token, 5, 1)).data.watched, 17);
  assert.equal((await progress(lesson, token, 10, 5)).data.watched, 17);
  assert.equal((await progress(lesson, token, 20, 40)).data.watched, 17);
  const other = catalog[1];
  await api('/courses/' + other.id + '/enroll', {});
  await api('/courses/' + other.id + '/lectures/' + other.lectures[0].id + '/play', { position: 0 });
  assert.equal((await progress(lesson, token, 25, 5)).status, 409);
  assert.equal((await api(base)).data.watched, 17);
});

test('all endpoints and checkpoints plus 80% scores gate one immutable public certificate', async t => {
  const course = catalog[1];
  const { api, base, route, play, progress, watchEnd } = await fixture(t, course);
  await api(base + '/enroll', {});
  const total = course.lectures.reduce((sum, l) => sum + l.duration, 0);
  const exact = total * 0.8;
  const lengths = course.lectures.map(l => l.duration);
  lengths[4] = 100;
  lengths[3] = exact - 1 - lengths[0] - lengths[1] - lengths[2] - lengths[4];
  for (const [i, l] of course.lectures.entries()) {
    await watchEnd(l, lengths[i]);
    const lesson = (await api(base)).data.lectures[i];
    assert.ok(lesson.ended);
    assert.ok(lesson.questions.every(q => !('answer' in q)));
    if (i === 4) continue;
    const answers = l.questions.map(q => q.answer);
    if (i === 0) answers[0] = (answers[0] + 1) % l.questions[0].options.length;
    assert.equal((await api(route(l) + '/checkpoint', { answers })).data.course.certificateId, null);
  }
  const final = course.lectures[4];
  const wrong = final.questions.map(q => (q.answer + 1) % q.options.length);
  let result = (await api(route(final) + '/checkpoint', { answers: wrong })).data.course;
  assert.equal(result.correct, 7);
  assert.equal(result.submitted, 5);
  assert.equal(result.watched, Math.round((exact - 1) * 1000) / 1000);
  assert.equal(result.certificateId, null);
  const passing = [final.questions[0].answer, wrong[1]];
  result = (await api(route(final) + '/checkpoint', { answers: passing })).data.course;
  assert.equal(result.correct, 8); assert.ok(result.certificateId);
  assert.equal(result.credited,total);
  const token = await play(final, 0);
  result = (await progress(final, token, 1, 1, 'stop')).data;
  assert.equal(result.watched, exact);
  assert.ok(result.certificateId);
  const record = (await api('/certificates/' + result.certificateId, undefined, '')).data;
  assert.equal(record.recipient, 'Example Learner');
  assert.ok(record.started_at && record.started_at<=record.issued_at);
  assert.equal(typeof record.topics,'string');
  assert.equal(record.total, total); assert.equal(record.correct, 8);
  assert.ok(!('institute' in record));
  assert.ok(!('learner' in record));
  assert.ok(!('watched' in record));
  assert.match(record.learnerId,/^MG-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
  assert.ok(record.courseId);
  const retry = (await api(route(final) + '/checkpoint', { answers: wrong })).data.course;
  assert.equal(retry.correct, 8);
  assert.equal(retry.certificateId, record.id);
  await api(route(final) + '/checkpoint', { answers: final.questions.map(q => q.answer) });
  assert.deepEqual((await api('/certificates/' + record.id, undefined, '')).data, record);
  const qr = await api('/certificates/' + record.id + '/qr', undefined, '');
  assert.equal(qr.status, 200);
  // Even a localhost request must produce a QR that works outside this machine.
  const expected=await require('qrcode').toString('https://marg-darshak.com/verify/'+record.id,
    {type:'svg',margin:4,errorCorrectionLevel:'M'});
  assert.ok(qr.data===expected, 'The QR must encode this record on the public verification domain');
  assert.equal((await api('/certificates/missing/qr', undefined, '')).status,404);
});

test('full watch time and a passing score still require the final checkpoint', async t => {
  const course = catalog[1];
  const { api, base, route, watchEnd } = await fixture(t, course);
  await api(base + '/enroll', {});
  for (const lecture of course.lectures) await watchEnd(lecture, lecture.duration);
  for (const [index, lecture] of course.lectures.slice(0, 4).entries()) {
    const answers = lecture.questions.map(q => q.answer);
    const result = (await api(route(lecture) + '/checkpoint', { answers })).data.course;
    assert.equal(result.submitted, index + 1);
    assert.equal(result.certificateId, null);
  }
  const missing = (await api(base)).data;
  assert.equal(missing.correct, 8); assert.equal(missing.watched, missing.total);
  const final = course.lectures[4];
  const complete = (await api(route(final) + '/checkpoint', { answers: final.questions.map(q => q.answer) })).data.course;
  assert.ok(complete.certificateId);
});

test('the public catalog exposes every published syllabus without a learner session', async t => {
  const published = require('./catalog');
  const { api } = await fixture(t, published[0], published);
  const catalogResponse = await api('/catalog', undefined, '');
  assert.equal(catalogResponse.status, 200);
  assert.equal(catalogResponse.data.length, 9);
  let videos = 0, seconds = 0;
  for (const summary of catalogResponse.data) {
    assert.match(summary.id, /^\d{9}$/);
    const detail = await api('/catalog/' + summary.id, undefined, '');
    assert.equal(detail.status, 200);
    assert.ok(!('institute' in detail.data) && !('institute' in summary));
    const { lectures, syllabus } = detail.data;
    assert.equal(lectures.length, summary.count);
    assert.equal(new Set(lectures.map(l => l.id)).size, lectures.length);
    assert.ok(lectures.every(l => /^[\w-]{11}$/.test(l.id) && l.duration > 0 && !('mediaUrl' in l) && l.questionCount === 2 && !('questions' in l)));
    assert.ok(lectures.every(l => syllabus[l.section]?.name && syllabus[l.section].topic));
    assert.equal(lectures.reduce((sum,l) => sum + l.duration, 0), summary.total);
    videos += summary.count; seconds += summary.total;
  }
  assert.equal(videos, 406); assert.equal(seconds, 711998);
  assert.ok(catalogResponse.data.some(c => c.subject === 'Finance' && c.weeks === 12));
  assert.ok(catalogResponse.data.some(c => c.subject === 'Programming'));
  assert.ok(catalogResponse.data.some(c => c.weeks === 4));
  assert.ok(catalogResponse.data.some(c => c.studyWeeks === 6));
  const path = '/courses/' + published[0].id;
  assert.equal((await api(path + '/enroll', {}, '')).status, 401);
  const enrolled = (await api(path + '/enroll', {})).data;
  assert.equal(enrolled.enrolled, true);
  assert.equal((await api('/courses/' + enrolled.id)).data.enrolled, true);
  assert.ok(published.every(c => c.lectures.every(l => /^https:\/\/media\.dev\.nptel\.ac\.in\/content\/mp4\/.+\.mp4$/.test(l.mediaUrl))));
  assert.equal(enrolled.lectures[0].mediaUrl, published[0].lectures[0].mediaUrl);
  assert.equal(enrolled.lectures[0].clipStart,13);
  assert.equal((await api('/catalog/' + published[0].id, undefined, '')).data.enrolled, false);
  assert.equal((await api('/catalog/unknown', undefined, '')).status, 404);
  for (const c of published) for (const l of c.lectures) for (const q of l.questions) {
    assert.ok(q.prompt && q.options[q.answer] && new Set(q.options).size === q.options.length);
  }
});

test('a one-second seek to the endpoint credits the entire lecture once and opens the quiz',async t=>{
  const {api,base,play,progress}=await fixture(t);
  const lecture=catalog[0].lectures[0];
  await api(base+'/enroll',{});
  let token=await play(lecture,0);
  const mid=await progress(lecture,token,lecture.duration/2,1,'tick');
  assert.equal(mid.data.credited,0);
  const end=await progress(lecture,token,lecture.duration,1,'ended');
  assert.equal(end.data.credited,lecture.duration);
  assert.equal(end.data.watched,0);
  assert.ok(end.data.lectures[0].questions.length);
  assert.equal(end.data.certificateId,null);
  token=await play(lecture,lecture.duration);
  assert.equal((await progress(lecture,token,lecture.duration,0,'ended')).data.credited,lecture.duration);
});

test('recording cuts keep saved progress aligned and preserve the end-of-lesson quiz',async t=>{
  const {describe}=require('./routes');
  const published=require('./catalog');
  for(const course of published){
    const source=require('./published/'+course.id.slice(6)+'.json');
    const videos=source.units.flatMap(u=>u.lectures);
    for(const [index,lesson] of course.lectures.entries()){
      const media=videos[index];
      assert.equal(lesson.duration+lesson.clipStart+(media.trimEnd||0),media.duration);
      assert.ok(lesson.clipStart>0 || lesson.headerCrops?.[0][0]===0);
      for(const [from,to] of lesson.headerCrops||[])assert.ok(from>=0 && to>from && to<=media.duration);
      if(media.trimEnd||media.clipEnd)assert.ok(lesson.clipEnd);
    }
  }
  const c=published.find(c=>c.id.endsWith('111104089')),l=c.lectures[0];
  const {api,base,play,progress}=await fixture(t,c,published);
  const saved=describe(c,{[l.id]:{resume:32,ranges:[[0,18],[l.duration+12,l.duration+100]]}},null,true).lectures[0];
  assert.equal(saved.resume,18);
  assert.equal(saved.watched,6);
  assert.equal(saved.clipStart,14);
  assert.equal(saved.clipEnd,true);
  await api(base+'/enroll',{});
  const token=await play(l,0);
  await progress(l,token,5,5,'tick');
  const resumed=(await api(base)).data.lectures[0];
  assert.equal(resumed.resume,5);
  assert.equal(resumed.watched,5);
  const done=(await progress(l,token,l.duration,1,'ended')).data;
  assert.equal(done.credited,l.duration);
  assert.equal(done.lectures[0].questions.length,2);
});
