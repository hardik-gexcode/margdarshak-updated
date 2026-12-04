import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

let youtubeReady;
// Keep final saves ahead of a newly selected lecture’s playback session.
let playbackQueue = Promise.resolve();
function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeReady) return youtubeReady;
  youtubeReady = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      youtubeReady = null;
      reject(new Error('The video player could not load. Check your connection and allow YouTube embeds.'));
    };
    const timeout = setTimeout(fail, 20000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      resolve(window.YT);
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return youtubeReady;
}

export default function CoursePlayer({ courseId, lecture, onProgress, onEnded }) {
  const { api } = useAuth();
  const host = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onProgress, onEnded };
  const resume = useRef(lecture.resume);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const { id, duration, title } = lecture;

  useEffect(() => {
    let disposed = false, player, playing = false, latest, previous, lastSent = 0;
    const base = '/courses/' + courseId + '/lectures/' + id;
    const position = () => Math.max(0, Math.min(duration, player?.getCurrentTime?.() || 0));
    const request = (path, body) => api(base + path, { method: 'POST', body, keepalive: true });
    function enqueue(task) {
      playbackQueue = playbackQueue.then(task).catch(e => {
        if (disposed) return;
        playing = false;
        latest = null;
        player?.pauseVideo?.();
        setError(e.message);
      });
    }
    function start(pos) {
      const segment = {};
      latest = segment;
      playing = true;
      previous = { pos, at: performance.now() };
      lastSent = previous.at;
      enqueue(async () => { segment.token = (await request('/play', { position: pos })).token; });
    }
    function send(event, pos) {
      const segment = latest;
      if (!segment) return;
      enqueue(async () => {
        if (!segment.token) return;
        const course = await request('/progress', { event, position: pos, token: segment.token });
        if (disposed) return;
        callbacks.current.onProgress(course);
        if (event === 'ended') {
          if (course.lectures.find(l => l.id === id).ended) callbacks.current.onEnded(id);
          else setError('The final seconds were not saved. Replay the end of this lecture to open its checkpoint.');
        }
      });
    }
    function stop() {
      if (!playing) return;
      playing = false;
      send('stop', previous.pos);
    }
    function observe() {
      if (!playing) return;
      const pos = position(), at = performance.now();
      const delta = pos - previous.pos;
      const expected = (at - previous.at) / 1000 * (player.getPlaybackRate() || 1);
      // Buffering and scrubbing can move the playhead without playing the gap.
      if (delta < -0.05 || delta > expected + 0.75 || at - previous.at > 6000) {
        stop();
        start(pos);
        return;
      }
      previous = { pos, at };
      if (at - lastSent >= 5000) {
        lastSent = at;
        send('tick', pos);
      }
    }
    function hide() {
      if (document.hidden) {
        stop();
        player?.pauseVideo?.();
      }
    }
    function pageHide() { stop(); }
    const target = document.createElement('div');
    host.current.replaceChildren(target);
    loadYouTube().then(YT => {
      if (disposed) return;
      player = new YT.Player(target, {
        videoId: id, width: '100%', height: '100%',
        playerVars: { origin: window.location.origin, playsinline: 1, rel: 0, start: resume.current },
        events: {
          onReady: ({ target: video }) => { video.getIframe().title = title; },
          onStateChange: ({ data }) => {
            if (disposed) return;
            if (data === YT.PlayerState.PLAYING) {
              const playingId = new URL(player.getVideoUrl(), window.location.origin).searchParams.get('v');
              if (playingId !== id) {
                stop();
                player.cueVideoById(id);
                return;
              }
              if (document.hidden) player.pauseVideo();
              else if (!playing) start(position());
            } else if (data === YT.PlayerState.ENDED) {
              playing = false;
              send('ended', duration);
            } else if (data === YT.PlayerState.PAUSED || data === YT.PlayerState.BUFFERING) {
              stop();
            }
          },
          onError: () => {
            if (disposed) return;
            stop();
            setError('YouTube could not play this NPTEL lecture. Check your connection and retry.');
          },
        },
      });
    }).catch(e => { if (!disposed) setError(e.message); });
    const timer = setInterval(observe, 400);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', pageHide);
    return () => {
      disposed = true;
      stop();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', pageHide);
      player?.destroy?.();
    };
  }, [api, courseId, id, duration, title, retry]);

  return <>
    <div className="cp-player" ref={host} aria-label={title}/>
    {error && <div className="cp-alert" role="alert">{error} <button type="button" onClick={() => {
      resume.current = lecture.ended ? Math.max(0, duration - 10) : Math.min(lecture.resume, duration - 10);
      setError(''); setRetry(r => r + 1);
    }}>Reload player</button></div>}
  </>;
}
