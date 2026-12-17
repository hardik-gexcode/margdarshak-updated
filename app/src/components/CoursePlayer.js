import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

// Finish the old lecture's last save before acquiring a new playback session.
let playbackQueue = Promise.resolve();

export default function CoursePlayer({ courseId, lecture, onProgress, onEnded }) {
  const { api } = useAuth();
  const element = useRef(null);
  const resume = useRef(lecture.resume);
  const callbacks = useRef({});
  callbacks.current = { onProgress, onEnded };
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const { id, title, duration, mediaUrl, clipEnd } = lecture;

  useEffect(() => {
    if (!mediaUrl) return;
    const video = element.current;
    let disposed = false, session = null, lastPosition = 0, lastSeen = 0, lastSent = 0;
    const base = '/courses/' + courseId + '/lectures/' + id;
    const position = () => Math.max(0, Math.min(duration, video.currentTime));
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
        const updated = await request('/progress', { event, position: pos, token: current.token });
        if (disposed) return;
        callbacks.current.onProgress(updated);
        if (event === 'ended') {
          if (updated.lectures.find(l => l.id === id)?.ended) callbacks.current.onEnded(id);
          else {finishing=false;setError('Could not save completion. Go to the end to try again.');}
        }
      });
    }
    function start() {
      if (document.hidden) { video.pause(); return; }
      if (session || video.paused || video.seeking || video.ended || video.readyState < 3) return;
      const current = {};
      session = current;
      lastPosition = position();
      lastSeen = lastSent = performance.now();
      const initial = lastPosition;
      enqueue(async () => { current.token = (await request('/play', { position: initial })).token; });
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
      if (now - lastSent >= 5000) { lastSent = now; send('tick', pos); }
    }
    function ready() {
      if (resume.current > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(resume.current, Math.max(0, video.duration - 1));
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
    // Two archive files contain duplicated footage or a black tail after the lecture.
    // Stop at the instructional endpoint, including in browsers that pause on a media fragment.
    let finishing = false;
    function clipBoundary() {
      if (clipEnd && !video.seeking && video.currentTime >= duration - 0.05 && !finishing) {
        finish();
        video.pause();
      }
    }
    function afterSeek() {
      const end=clipEnd ? Math.min(duration,video.duration) : video.duration;
      if (Number.isFinite(end) && end>0 && video.currentTime >= end - 0.05) {
        finish();video.pause();return;
      }
      if(!finishing) start();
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
    const events = { loadedmetadata: ready, playing: start, waiting: stop, seeking: stop,
      seeked: afterSeek, pause, timeupdate: clipBoundary, ended: finish, error: fail };
    Object.entries(events).forEach(([name, handler]) => video.addEventListener(name, handler));
    video.src = mediaUrl + (clipEnd ? '#t=0,' + duration : '');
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
      video.removeAttribute('src');
      video.load();
    };
  }, [api, courseId, id, duration, mediaUrl, clipEnd, retry]);

  if (!mediaUrl) return <div className="cp-paused" role="status">This recording is currently unavailable.</div>;
  return <>
    <video ref={element} className="cp-player cp-native-video" controls playsInline
      preload="metadata" controlsList="nodownload noremoteplayback" aria-label={title}/>
    {error && <div className="cp-alert" role="alert">{error} <button type="button" onClick={() => {
      resume.current = Math.min(lecture.resume || 0, Math.max(0, duration - 8));
      setError(''); setRetry(r => r + 1);
    }}>Reload lecture</button></div>}
  </>;
}
