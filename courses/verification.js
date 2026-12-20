const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const dates = new Intl.DateTimeFormat('en-GB', {
  day:'2-digit', month:'short', year:'numeric', timeZone:'Asia/Kolkata'
});
function date(value) {
  const d = new Date(value);
  return value && Number.isFinite(d.getTime()) ? dates.format(d) : 'Unavailable';
}
function duration(seconds) {
  const mins = Math.floor(seconds / 60);
  return mins >= 60 ? Math.floor(mins / 60)+'h '+(mins % 60)+'m' : mins ? mins+'m' : Math.floor(seconds)+'s';
}
const icon = '/assets/margdarshak-icon.png';
const brand = '<img src="/assets/margdarshak-brand.png" alt="Margdarshak">';
const check = '<svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36"><circle cx="18" cy="18" r="17" fill="#08745a"/><path d="m10 18 5 5 11-11" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const waves = `<svg class="award-waves" viewBox="0 0 1580 370" preserveAspectRatio="none" aria-hidden="true" fill="none">
  <path d="M-15 349 C 150 41 344 370 598 241 S 872 45 1105 131 C 1285 185 1433 306 1590 273" stroke="#eca405" stroke-width="9"/>
  ${Array.from({length:34},(_,i)=>{
    const t=i/33, swell=Math.sin(Math.PI*t);
    const d=['M',-10,180+151*t,'C',138+62*t,4+400*t,339,282-103*swell,546,236+18*t,
      'C',670,209+100*t+58*swell,751,-2+334*t,901,55+250*t,
      'C',1051,112+157*t,1166,161+89*t+62*swell,1320,246-105*t+72*swell,
      'C',1440,313-197*t+72*swell,1510,346-234*t,1590,324-52*t];
    return `<path d="${d.map(n=>typeof n==='number'?n.toFixed(1):n).join(' ')}" stroke="${i%2?'#327bc6':'#1e6ca9'}" stroke-width="${(1.2+3.8*(1-t)).toFixed(2)}" opacity="${(.85-.45*t).toFixed(2)}"/>`;
  }).join('')}
</svg>`;

// Keep the first response readable even when a scanner blocks scripts or external styles.
let css;
function layout(title, content) {
  if (css === undefined) {
    try { css = fs.readFileSync(path.join(__dirname,'verification.css'),'utf8'); }
    catch { css = '.mg-brand img{width:160px}.award-waves{display:none}body{font:16px system-ui;overflow-wrap:anywhere}'; }
  }
  return `<!doctype html><html lang="en-IN"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
    <title>${title} · Margdarshak</title><link rel="icon" href="${icon}">
    <style>${css}</style></head>
    <body><main class="cp-verification">
      <header class="cp-verify-nav"><a class="mg-brand" href="/">${brand}</a><span>Certificate verification</span></header>
      ${content}
      <footer class="support"><a href="/contact">Contact support</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
      <p>© ${new Date().getFullYear()} Margdarshak Technologies Pvt Ltd. All rights reserved.</p></footer>
    </main></body></html>`;
}

function failure(status) {
  const unavailable = status === 503;
  const heading = unavailable ? 'Verification temporarily unavailable' : 'Certificate could not be verified';
  return layout(heading, `<section class="verify-summary" role="alert"><h1>${heading}</h1>
    <p>${unavailable ? 'We couldn’t reach the certificate records. Please try again in a moment.' :
      'No Margdarshak certificate matches this link. Scan the full QR code again or check the certificate ID.'}</p>
    <div class="actions">
      ${unavailable ? '<a class="cp-btn" href="">Try again</a>' : ''}
      <a class="cp-btn secondary" href="mailto:support@marg-darshak.com?subject=Certificate%20verification">Email support</a>
    </div></section>`);
}

async function verified(record) {
  const name = String(record.recipient || '').trim();
  const issued = date(record.issued_at);
  const score = record.questions > 0 ? Math.floor(record.correct*100/record.questions)+'%' : 'Unavailable';
  const fields = [['Learner',name],['Learner ID',record.learnerId],['Course',record.title],
    ['Course ID',record.courseId],['Completed',issued],['Quiz score',score],['Certificate ID',record.id]];
  // Embed the QR so that print/save works even on a slow connection.
  const svg = await certificateQR(record.id);
  const qr = 'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
  return layout('Course completion verified', `
    <section class="verify-summary" id="summary">
      ${check}<h1>Course completion verified</h1>
      <p>Vocational skill development course · Issued by Margdarshak</p>
      <dl>${fields.map(([label,value])=>`<div><dt>${label}</dt><dd dir="auto">${escape(value)}</dd></div>`).join('')}</dl>
      <div class="actions"><a class="cp-btn" href="#certificate">View full certificate</a>
        <button class="cp-btn secondary" hidden id="print">Print / Save PDF</button>
      </div>
    </section>
    <section class="verify-full" id="certificate" tabindex="-1">
      <article class="award" aria-label="Certificate of Achievement">
        <div class="award-brand mg-brand">${brand}</div>
        <div class="award-category">Vocational Skill Development</div>
        <div class="award-copy">
          <h1>Certificate of Achievement</h1><p>This certificate is proudly presented to</p>
          <h2 dir="auto" style="font-size:${Math.max(1.35,Math.min(3.65,112/Math.max(1,name.length)))}cqw">${escape(name)}</h2>
          <p>for successfully completing <strong>${escape(record.title)}</strong>${record.topics?' covering':'.'}</p>
          ${record.topics?'<p class="award-topics">'+escape(record.topics)+'</p>':''}
        </div>
        <footer class="award-foot">
          <div class="award-issuer"><div>Margdarshak</div><strong>Issued by Margdarshak</strong>
            <p>Course duration · ${duration(record.total)}</p><p>Learner ID · ${escape(record.learnerId)}</p>
            <p>Checkpoint score · ${score}</p>
          </div>
          <img class="award-qr" src="${qr}" alt="Scan to verify this certificate on Margdarshak">
          <div class="award-dates">
            ${record.started_at?'<p>Start date · '+date(record.started_at)+'</p>':''}
            <p>End date · ${issued}</p><p class="award-issue">Issued · ${issued}</p>
            <p>Certificate ID</p><span>${escape(record.id)}</span>
          </div>
        </footer>${waves}
      </article>
      <div class="award-caption"><a href="#summary">Back to verification details</a></div>
    </section>
    <script>
      var printButton=document.getElementById('print');
      if(typeof window.print==='function'){
        printButton.hidden=false;
        printButton.onclick=function(){window.print()};
      }
    </script>`);
}

function verificationUrl(id) {
  return 'https://marg-darshak.com/verify/' + encodeURIComponent(id);
}

function certificateQR(id) {
  return QRCode.toString(verificationUrl(id), {type:'svg',margin:4,errorCorrectionLevel:'M'});
}

function registerVerification(app, findCertificate, timeoutMs=8000) {
  app.get(['/verify', '/verify/:id'], async (req,res)=>{
    res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}).type('html');
    const id = (req.params.id || '').trim();
    if(!id || id.length > 128)return res.status(404).send(failure(404));
    if(req.hostname === 'margdarshak-updated.vercel.app')return res.redirect(302,verificationUrl(id));
    if(!findCertificate)return res.status(503).send(failure(503));
    let timer;
    try{
      const timeout = new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(new Error('Certificate lookup timed out')),timeoutMs);
      });
      const record = await Promise.race([findCertificate(id),timeout]);
      if(!record)return res.status(404).send(failure(404));
      return res.send(await verified(record));
    }catch{
      return res.status(503).send(failure(503));
    }finally{clearTimeout(timer);}
  });
}
module.exports={registerVerification,certificateQR};
