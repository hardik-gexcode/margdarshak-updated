import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

// Finish the old lecture's last save before acquiring a new playback session.
let playbackQueue = Promise.resolve();

export default function CoursePlayer({ courseId, lecture, onProgress, onEnded }) {
  const { api, user } = useAuth();
  const element = useRef(null);
  const resume = useRef(lecture.resume);
  const headerCrops = useRef(lecture.headerCrops || []);
  const callbacks = useRef({});
  callbacks.current = { onProgress, onEnded };
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const { id, title, duration, mediaUrl, clipStart = 0, clipEnd } = lecture;
  const bookmark = user?.id ? ['mg_resume',user.id,courseId,id].join(':') : null;

  useEffect(() => {
    if (!mediaUrl) return;
    const video = element.current;
    let disposed = false, session = null, lastPosition = 0, lastSeen = 0, lastSent = 0, lastLocal = 0;
    let confirmed = resume.current;
    // Store only the cursor, never a login token, answers, or completion credit.
    // Discard it when another device has moved the server's resume point.
    function bookmarkPosition(){
      try {
        const saved=bookmark && JSON.parse(localStorage.getItem(bookmark));
        if(saved && saved.base===confirmed && Date.now()-saved.at<86400000 &&
          Number.isFinite(saved.pos) && saved.pos>=0 && saved.pos<duration)return saved.pos;
      } catch { /* The player still works with browser storage disabled. */ }
      return confirmed;
    }
    function remember(pos){
      try {
        if(bookmark)localStorage.setItem(bookmark,JSON.stringify({base:confirmed,pos:Math.floor(pos),at:Date.now()}));
      } catch { /* A failed local write must never stop the video. */ }
    }
    function forget(){
      try { if(bookmark)localStorage.removeItem(bookmark); } catch { /* Storage unavailable. */ }
    }
    const base = '/courses/' + courseId + '/lectures/' + id;
    const endTime = clipStart + duration;
    const position = () => Math.max(0, Math.min(duration, video.currentTime - clipStart));
    // Narration sometimes starts on the title slide. Crop just its header
    // during the measured intervals, leaving the audio and controls intact.
    let cropped = false;
    function updateHeader(time) {
      const active = headerCrops.current.some(([from, to]) => time >= from && time < to);
      if (active === cropped) return;
      video.classList.toggle('cp-title-crop', active);
      cropped = active;
    }
    function beforeStart() {
      if (video.currentTime >= clipStart - 0.01) return false;
      video.currentTime = clipStart;
      return true;
    }
    const request = (path, body) => api(base + path, { method: 'POST', body, keepalive: true });

    function enqueue(task) {
      playbackQueue = playbackQueue.then(task).catch(e => {
        if (disposed) return;
        session = null;
        finishing = false;
        video.pause();
        setError(e.message);
      });
    }
    function send(event, pos) {
      const current = session;
      if (!current) return;
      if (event !== 'tick') session = null;
      enqueue(async () => {
        if (!current.token) return;
        const updated = await request('/progress', { event, position: pos, token: current.token, compact: true, sync: 2 });
        const saved=updated.progress || updated.lectures.find(l=>l.id===id);
        if(saved){
          confirmed=resume.current=saved.resume;
          if(!session||session===current)forget();
        }
        if (disposed) return;
        callbacks.current.onProgress(updated);
        if (event === 'ended') {
          if (saved?.ended) callbacks.current.onEnded(id);
          else {finishing=false;setError('Could not save completion. Go to the end to try again.');}
        }
      });
    }
    function start() {
      if (document.hidden) { video.pause(); return; }
      if (finishing || beforeStart() || session || video.paused || video.seeking || video.ended || video.readyState < 3) return;
      const current = {};
      session = current;
      lastPosition = position();
      lastSeen = lastSent = lastLocal = performance.now();
      const initial = lastPosition;
      enqueue(async () => {
        const opened=await request('/play',{position:initial,sync:2});
        current.token=opened.token;
        // Old API versions still receive their original five-second saves.
        current.interval=(opened.syncSeconds||5)*1000;
        current.initial=initial;
        current.ranges=opened.ranges;
      });
    }
    function stop() { send('stop', lastPosition); }
    function sample() {
      if (!session || video.seeking || video.ended) return;
      const pos = position(), now = performance.now();
      const delta = pos - lastPosition;
      if (delta < -0.05 || delta > (now - lastSeen) / 1000 * video.playbackRate + 0.75 || now - lastSeen > 6000) {
        stop(); start(); return;
      }
      lastPosition = pos;
      lastSeen = now;
      if (now - lastLocal >= 5000) {
        lastLocal=now;
        remember(pos);
        // Match the existing display cadence, counting replays only once.
        // Only server acknowledgements can change scores or earned hours.
        if(session.ranges){
          const from=session.initial;
          const watched=session.ranges.reduce((n,[a,b])=>n+Math.max(0,b-a)
            -Math.max(0,Math.min(pos,b)-Math.max(from,a)),Math.max(0,pos-from));
          callbacks.current.onProgress({progress:{id,watched:Math.min(duration,Math.floor(watched)),resume:Math.floor(pos)}});
        }
      }
      if (session.token && now - lastSent >= session.interval) { lastSent = now; send('tick', pos); }
    }
    function ready() {
      const target = clipStart + Math.min(bookmarkPosition() || 0, Math.max(0, duration - 1));
      updateHeader(target);
      if (Number.isFinite(video.duration) && Math.abs(video.currentTime - target) > 0.05) {
        video.currentTime = Math.min(target, Math.max(0, video.duration - 1));
      }
    }
    function finish() {
      if(finishing || disposed) return;
      finishing = true;
      // Seeking can pause the player and release the previous session.
      // A new session at the endpoint earns completion without adding playback time.
      if (!session) {
        const current={};
        session=current;
        enqueue(async()=>{current.token=(await request('/play',{position:duration})).token;});
      }
      send('ended',duration);
    }
    // Enforce the same bounds for browsers that ignore media fragments and
    // for manual seeks on the native timeline, which shows the original MP4.
    let finishing = false;
    function seeking() {
      stop();
      if (beforeStart()) return;
      if (clipEnd && video.currentTime > endTime) video.currentTime = endTime;
      updateHeader(video.currentTime);
    }
    function clipBoundary() {
      if (video.seeking || finishing || disposed) return;
      updateHeader(video.currentTime);
      if (clipEnd && video.currentTime >= endTime - 0.05) {
        finish();
        video.pause();
      }
    }
    function afterSeek() {
      if (beforeStart()) return;
      updateHeader(video.currentTime);
      const end = clipEnd ? Math.min(endTime, video.duration) : video.duration;
      if (Number.isFinite(end) && end > 0 && video.currentTime >= end - 0.05) {
        finish(); video.pause(); return;
      }
      if (!finishing) start();
    }
    function pause() {
      clipBoundary();
      if (!video.ended && !finishing) { sample(); stop(); }
    }
    function hide() { if (document.hidden) { stop(); video.pause(); } }
    function fail() {
      stop();
      setError('This lecture could not be streamed. Check your connection and retry.');
    }
    const events = { loadedmetadata: ready, playing: start, waiting: stop, seeking,
      seeked: afterSeek, pause, timeupdate: clipBoundary, ended: finish, error: fail };
    Object.entries(events).forEach(([name, handler]) => video.addEventListener(name, handler));
    updateHeader(clipStart);
    video.src = mediaUrl + (clipStart || clipEnd ? '#t=' + clipStart + (clipEnd ? ',' + endTime : '') : '');
    video.load();
    const timer = setInterval(sample, 400);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', stop);
    return () => {
      disposed = true;
      stop();
      clearInterval(timer);
      Object.entries(events).forEach(([name, handler]) => video.removeEventListener(name, handler));
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', stop);
      video.classList.remove('cp-title-crop');
      video.removeAttribute('src');
      video.load();
    };
  }, [api, courseId, id, duration, mediaUrl, clipStart, clipEnd, retry, bookmark]);

  if (!mediaUrl) return <div className="cp-paused" role="status">This recording is currently unavailable.</div>;
  return <>
    <div className="cp-video-frame"><video ref={element} className="cp-player cp-native-video" controls playsInline
      preload="metadata" controlsList="nodownload noremoteplayback" aria-label={title}/></div>
    {error && <div className="cp-alert" role="alert">{error} <button type="button" onClick={() => {
      resume.current = Math.min(lecture.resume || 0, Math.max(0, duration - 8));
      setError(''); setRetry(r => r + 1);
    }}>Reload lecture</button></div>}
  </>;
}
