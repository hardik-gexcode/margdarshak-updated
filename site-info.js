// Public support and policy pages remain available without a learner session or a database query.
const {operator,email,metadata}=require('./search');
const paymentSubject='Margdarshak payment issue';
const contact=(subject,label=email)=>`<a href="mailto:${email}?subject=${encodeURIComponent(subject)}">${label}</a>`;
const safePayment='Never send your password, OTP, UPI PIN, CVV, full card number or bank login details. Hide unrelated transactions and account details in any screenshot.';
const rights='© 2026 '+operator+'. All rights reserved.';
const jurisdiction='Indian law governs these terms. Courts in Rajasthan, India will hear disputes where permitted by law. You retain the right to approach any consumer commission, court or other authority available to you under applicable law.';
const pages={
  about:{
    label:'About Margdarshak',title:'About Margdarshak',
    intro:'Margdarshak is a career guidance and vocational learning platform for students and job seekers in India, operated by Margdarshak Technologies Pvt Ltd.',
    sections:[
      ['Plan your next career step','Choose a role you want to explore and tell us about the skills you already have. The AI skill scan helps you identify gaps. The roadmap generator turns those gaps into a 90-day learning plan.'],
      ['Learn at your own pace','Explore courses in programming, finance, databases and data science. You can read each syllabus, see the lecture list and compare study time before signing in.',
        '<a href="/courses">Explore vocational courses</a>'],
      ['Check a certificate','Margdarshak issues a certificate when you complete all lectures and checkpoints and score at least 80% overall. Scan its QR code to check the learner ID, course name and completion date on this website.'],
      ['Reach our team','For questions about your account, courses or certificates, <a href="/contact">contact support</a>. For a payment issue, see <a href="/refunds">payments and refunds</a>.']
    ]
  },
  contact:{
    label:'Contact us',title:'How can we help?',
    intro:'Email our support team for help with your account, a payment or a certificate.',
    sections:[
      ['Payment issues','Include the course or pass, amount, payment date, payment method and transaction reference. For payments through a class coordinator, include their name and your class or receipt reference. If you were charged, check your payment status before paying again.',
        `${contact(paymentSubject,'Email payment support')} · <a href="/refunds">Request a refund review</a>`],
      ['Accounts and courses','Write from the email you used to sign up if possible. Include the course title, where you got stuck and any error message. For a sign-in issue, tell us which device and browser you used.'],
      ['Certificates','For a missing certificate, name correction or QR verification issue, share your course title and learner ID. Include the certificate ID if one has been issued.'],
      ['Complaints and privacy requests',`To raise a complaint, describe what happened and how you would like us to resolve it. For help with your personal data, read the <a href="/privacy">Privacy Policy</a> or ${contact('Margdarshak privacy request','email a privacy request')}.`]
    ]
  },
  terms:{
    label:'Terms of Use',title:'Terms of Use',
    intro:`Margdarshak™ is a learning and career guidance platform operated by ${operator}.`,
    sections:[
      ['Using your account','You can browse the course catalog without signing in. Register with accurate information to enroll. Use your own account, keep your sign-in details private and tell us if you suspect someone else has access.'],
      ['Course access and payment','Choose one course or the all-course pass. The total shown before payment reflects any applied discount. Online payments require confirmation. If you paid a class coordinator, submit a request and wait for an admin to verify it. A full discount requires you to complete the free checkout.',
        'Read about <a href="/refunds">payments, cancellations and refund reviews</a> before you pay.'],
      ['Learning and certificates','Reach the end of every lecture, submit every checkpoint and achieve at least 80% overall. Reaching the end of a lecture, including by seeking, credits its duration once. Course duration describes the length of the material. We record playback separately.',
        'Margdarshak issues a vocational course completion certificate. It carries no academic credit. Anyone with the certificate link or QR code can check the published record.'],
      ['Career guidance','AI suggestions, skill scans and roadmaps can contain mistakes. Check course requirements and job details with the relevant institution or employer before acting. We do not guarantee admission, placement or earnings.'],
      ['Copyright and trademarks',`Margdarshak™ is a trademark of ${operator}. We reserve our rights in our original site content, software and assessments. Third-party lectures, logos, names and trademarks belong to their respective owners. Their own licences and terms apply.`,
        'Use your course access for your own learning. Do not share accounts, bypass access controls, misrepresent a certificate or reproduce protected material without permission or a legal right to do so.'],
      ['Governing law and jurisdiction',jurisdiction],
      ['Questions or complaints',`Please ${contact('Margdarshak terms enquiry','contact support')} with any concerns about these terms or your access. See our <a href="/privacy">Privacy Policy</a> for how we handle your information.`]
    ]
  },
  privacy:{
    label:'Privacy Policy',title:'Privacy Policy',
    intro:`This policy explains how ${operator} uses information when you learn with Margdarshak™.`,
    sections:[
      ['Your account','We use your name, email, password hash and sign-in sessions to manage access. If you add a photo, city, education, skills or career goals, we use them to provide your profile and guidance. Your display name, XP and level can appear on the learner leaderboard.'],
      ['Courses, payments and support','We store enrollment, lecture progress, playback samples, checkpoint scores, certificates, order totals, discounts, payment references and approval decisions. When you submit a coordinator payment, we store the coordinator name and any class or receipt reference you provide.',
        'Authorized staff can review account details and activity such as sign-ins, course progress and payment requests. We use this information to deliver courses, resolve complaints, check payments and prevent misuse. Support emails include the details you choose to share.'],
      ['Public certificate verification','Anyone with a verification link or QR code can see the learner name, public learner ID, course title and ID, score, completion date and certificate ID. The full certificate can include the enrollment date, lecture source and topics. The verification page does not display the account email or password.'],
      ['Cookies and local storage','We use browser storage for learner sessions, profile details, theme settings and staff notification preferences. Admin sessions use a secure cookie on the live site. Sign out on shared devices. Clearing browser data can sign you out.'],
      ['Service providers','We use Vercel for hosting and Turso for database storage. For AI features we may send relevant profile details, skills, career goals or syllabus topics to Google Gemini. We save results and track usage to provide guidance and manage limits.',
        'When online payment is offered, Razorpay processes payment information and returns payment status and identifiers. Lecture hosts and other embedded services can receive your IP address and browser information when your device requests their content.'],
      ['Retention and your choices',`We keep records for account access, progress, certificate verification, payment reconciliation, dispute handling and applicable legal requirements. You can edit your profile or email ${contact('Margdarshak privacy request')} to ask about your data, request access, correction or deletion, or raise a privacy complaint. We may need to verify your identity and retain some records as required by law.`]
    ]
  },
  refunds:{
    label:'Payments & refunds',title:'Payments, cancellations and refunds',
    intro:'If you paid but cannot enroll, check your course page first. Avoid making a second payment while the first is being verified.',
    sections:[
      ['Want to pay online?',`If online checkout is unavailable, email ${contact('Online payment enquiry')} for payment instructions. Include the course or pass you want and the total shown after any discount. Sending an enquiry does not start a payment or unlock a course.`],
      ['Checking a payment','Sign in with the same account you used for checkout. Open the course or all-course pass and select <strong>Check payment status</strong> if available. An unfinished checkout or a payment screenshot alone does not unlock access.'],
      ['Paid to a class coordinator','Select <strong>Paid to class coordinator</strong> after paying, enter the coordinator’s name and confirm the amount. While your request shows <strong>Awaiting approval</strong>, an admin needs to verify the payment. If declined, check the reason and contact your coordinator before resubmitting.'],
      ['Cancellations','Before paying online, you can close checkout. Closing the window does not reverse a payment that has already gone through. If you have paid, or submitted an incorrect coordinator request, contact support to request a cancellation review.'],
      ['Request a payment or refund review',`Email ${contact(paymentSubject)} from your registered address if possible. Tell us if you see a duplicate charge, paid for the wrong plan, lost access or need another issue reviewed.`,
        '<ul><li>Course title or all-course pass</li><li>Payment amount, date and method</li><li>Transaction ID or coordinator name and receipt reference, if available</li><li>What happened and the outcome you are requesting</li></ul>',
        `<div class="info-warning">${safePayment}</div>`],
      ['After your request','We review the payment and access records and may ask for more information by email. The outcome depends on the circumstances and applicable law. Submitting a request does not guarantee a refund. A confirmed full refund can remove the access granted by the refunded purchase. Your statutory consumer rights remain in place.']
    ]
  }
};
const arrow='<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19 19 5M5 5h14v14"/></svg>';
function infoPage(slug){
  const page=pages[slug];
  const links=Object.entries(pages).map(([key,item])=>`<a href="/${key}" ${slug===key?'aria-current="page"':''}>${item.label}</a>`).join('');
  const sections=page.sections.map(([heading,...content])=>`<section${heading==="Governing law and jurisdiction"?' id="jurisdiction"':""}><h2>${heading}</h2>${content.map(text=>/^<(?:ul>|div )/.test(text)?text:`<p>${text}</p>`).join('')}</section>`).join('');
  const subject=slug==='refunds'?paymentSubject:slug==='privacy'?'Margdarshak privacy request':'Margdarshak support';
  return `<!doctype html>
<html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${metadata('/'+slug,slug==='about'?page.label+' | Career Guidance in India':page.label+' | Margdarshak',page.intro)}
<link rel="stylesheet" href="/assets/site-info.css"></head>
<body><header><div class="info-wrap info-head">
  <a class="info-logo" href="/"><img src="/assets/margdarshak-brand.png" alt="Margdarshak home"></a>
  <a class="info-courses" href="/courses">Explore courses ${arrow}</a>
</div></header>
<main class="info-wrap">
  <nav aria-label="Company, support and policies">${links}</nav>
  <div class="info-body"><article>
    <p class="info-label">${slug==='about'?'Our company':slug==='contact'?'Learner support':'Updated 17 December 2026'}</p>
    <h1>${page.title}</h1><p class="info-lead">${page.intro}</p>
    ${slug==='contact'?`<a class="info-email" href="mailto:${email}">${email} ${arrow}</a>`:''}
    ${sections}
  </article>
  <aside>
    <h2>${slug==='refunds'?'Payment support':slug==='privacy'?'Privacy requests':'Contact support'}</h2>
    <p>${operator}</p>
    ${contact(subject)}
    <a class="info-action" href="mailto:${email}?subject=${encodeURIComponent(subject)}">Write an email ${arrow}</a>
    <small>Keep your password, OTP, PIN and full card details private.</small>
  </aside></div>
</main>
<footer><div class="info-wrap"><span>${rights}</span><a href="/terms">Margdarshak™ · Rajasthan, India</a></div></footer>
</body></html>`;
}

function registerInfoPages(app){
  for(const slug of Object.keys(pages)){
    const html=infoPage(slug);
    app.get('/'+slug,(_req,res)=>res.type('html').send(html));
  }
}
module.exports={registerInfoPages,email,infoSlugs:Object.keys(pages)};
