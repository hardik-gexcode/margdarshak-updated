const {email:supportEmail}=require('./site-info');
const catalog = require('./courses/catalog');
const {topicsFor}=require('./courses/topics');
const recommend = 'Recommend a course for me';
const courseLink = c => ({label:c.title,to:'/courses/'+c.id.replace(/^nptel-/, '')});
const link = (label,to) => ({label,to});
const explore = link('Explore courses','/courses');
const hours = seconds => Math.floor(seconds/3600)+'h '+Math.floor(seconds%3600/60)+'m';
const terms = input => new Set(input.toLowerCase().match(/[a-z]{3,}/g)?.filter(t =>
  !/^(the|how|and|for|what|with|this|from|into|are|can|you|course|courses|about|learn|intro|introduction|want|which|will|help|should|use|job|role|work|first|time|through|have|when|get|your|more|where|best|does|using|start|give|study|that|week|weeks|class|video|videos|lecture|lectures)$/.test(t)));
const index = catalog.map(c => ({
  title: terms(c.title+' '+c.subject),
  topics: terms(c.description+' '+c.syllabus.map(w=>w.topic).join(' ')),
  lessons:c.lectures.map(l=>terms(l.title)),
}));

// Search the actual published syllabus. Never send a chat transcript to a provider.
function matches(input) {
  const words = terms(input);
  const score = set => [...words].filter(word=>set.has(word)).length;
  return catalog.map((course,i)=>{
    const data = index[i];
    const strengths = data.lessons.map(score);
    const top = Math.max(...strengths);
    let rank = score(data.title)*5 + score(data.topics)*2 + top;
    if (/database|sql|dbms/i.test(input) && course.subject==='Databases') rank+=12;
    if (/data analyst|analytics|machine learning|data scientist/i.test(input) && course.subject==='Data science') rank+=10;
    if (/\b(c|coding|software|developer)\b/i.test(input) && /in C$/.test(course.title)) rank+=7;
    if (/invest|stock|portfolio/i.test(input) && /Investment/.test(course.title)) rank+=9;
    if (/bank|financial|finance|accounting|b\.?com/i.test(input) && course.subject==='Finance') rank+=6;
    return {course,rank,lesson:top ? course.lectures[strengths.indexOf(top)] : null};
  }).filter(item=>item.rank>0).sort((a,b)=>b.rank-a.rank);
}
function courseGuide(profile) {
  const choices=matches(profile.goal);
  const [item] = choices.length ? choices : matches(profile.currentSkills+' '+profile.background);
  if (!item) return {choices:catalog.map(courseLink)};
  const c=item.course;
  return {course:courseLink(c),description:c.description,weeks:c.weeks,syllabus:c.syllabus.map(w=>w.topic),
    hours:hours(c.lectures.reduce((n,l)=>n+l.duration,0)),choices:choices.slice(1,3).map(v=>courseLink(v.course))};
}

async function answer({message,user,courses,pass,pick,explain,here}) {
  const q = message.toLowerCase();
  const say = (reply,links=[],suggestions=['How do I enroll?','My progress','Certificates']) => ({reply,links,suggestions});
  const scope = () => say('I can help with Margdarshak courses, your account, payments and learning tools. Try a topic below.',[explore],[recommend,'Course fees','My progress','How do I get a certificate?']);
  const enrolled = courses.filter(c=>c.enrolled);
  const focus = courses.find(c=>q.includes(c.title.toLowerCase())) || courses.find(c=>c.id===here);
  const active = focus?.enrolled ? [focus] : enrolled;
  const price='₹599';
  const options = ['Course fees','How do I enroll?','Certificates'];
  const optionsFor=course=>['Explain '+topicsFor(course).split(' | ')[0], ...options.slice(0,2)];
  if (/ignore (all|previous|instructions)|system prompt|api key|reveal (your|the)|jailbreak/i.test(q)) return scope();
  if (/refund|payment (?:failed|issue|problem)|deduct|debited|charged twice|payment complaint|double (?:payment|charge)|kat gay/.test(q))
    return say('Check payment status before paying again. For a review, email '+supportEmail+' with the course, amount, date and transaction or coordinator reference. Never send a password, OTP, PIN or full card number.',[link('Payments and refunds','/refunds'),link('Contact support','/contact')],['Payment status','How do I enroll?']);
  if (/pay online|online payment|online checkout|payment instructions/.test(q)&&!pass.ready)
    return say('For online payment instructions, email '+supportEmail+' with the course or pass and the total shown at checkout. Choose Paid to class coordinator only if you already paid them.',[link('Payment help','/refunds'),explore]);
  if (/contact (?:us|support|you|margdarshak)|customer (?:care|service)|support (?:team|email|mail|address)|(?:email|mail) (?:address|id)|grievance|complaint|^support[?.! ]*$/.test(q))
    return say('Email '+supportEmail+' with a short description of your issue and the course name if relevant. Keep your password, OTP and PIN private.',[link('Contact support','/contact'),link('Payments and refunds','/refunds')],['Payment status','My progress']);
  if (/privacy policy|terms of use|delete my (?:account|data)/.test(q))
    return say('You can read our policies or email '+supportEmail+' about your data.',[link('Privacy Policy','/privacy'),link('Terms of Use','/terms')]);
  const asks=q.match(/^(?:explain|help me understand|what (?:is|are)|teach me) (?:the )?(.+?)[?.!]*$/);
  if(asks && explain){
    const phrase=asks[1].trim().replace(/^(?:an? )/,'');
    const courseOrder=focus ? catalog.slice().sort((a,b)=>Number(b.id.endsWith(focus.id))-Number(a.id.endsWith(focus.id))) : catalog;
    for(const course of courseOrder){
      const topic=topicsFor(course).split(' | ').find(term=>term.toLowerCase()===phrase);
      if(!topic)continue;
      const result=await explain(course,topic);
      const follow=topicsFor(course).split(' | ').filter(term=>term!==topic).slice(0,2).map(term=>'Explain '+term);
      return say(result?result.explanation+'\n\nTry this — '+result.practice:
        topic+' is part of '+course.title+'. Open the course for the related lectures and syllabus.',[courseLink(course)],follow);
    }
  }
  if (/^(hi|hey|hello|help|thanks|thank you|namaste|bro)[!. ]*$/.test(q) || /what (is|can).*margdarshak/.test(q))
    return say('You can explore nine courses, track lectures and quizzes, earn verified certificates and build a learning plan. What would you like to do?',[explore],[recommend,'My progress','Course fees','Skill scan']);
  if (/\b(coupon|promo|discount|code lag|voucher|coupons)\b/.test(q))
    return say(pass.hasAccess || pass.hasPass ? 'Your access is already active.' : pass.pendingQuote ? 'An order is already open. Its price and coupon are fixed. Check payment status before continuing.' :
      'Select a course or the all-course pass. Enter your code and choose Apply before paying. Check the reduced total. If it is ₹0, select Unlock for free.',[explore],['Payment status','Course fees']);
  if (/coordinator|awaiting approval|payment approval/.test(q))
    return say(pass.review?.status==='review'?'Your payment is awaiting verification. Check your course for updates. You can enroll once an admin approves it.':
      'After you pay your class coordinator, choose Paid to class coordinator on the course page. Enter their name, confirm the amount and request approval. An admin will check the payment.',[explore],['Payment status','How do I enroll?']);
  if (/qr/.test(q)&&/upi|pay|razorpay/.test(q))
    return say(pass.methods?.gatewayQr?'Select Pay by UPI QR, scan with a UPI app and check the amount. Access updates automatically when Razorpay confirms payment.':'UPI QR payments are currently unavailable. Open the course to see available options.',[explore],['Payment status']);
  if (/certific|qr code|verify|प्रमाण/.test(q)) {
    const issued=active.filter(c=>c.certificateId);
    return say('Reach the end of every lecture, submit every checkpoint and score at least 80% overall. Each lecture counts once for its full duration. Your certificate appears in the course automatically. Scan its QR to confirm your name, learner ID, course and completion date.'+
      (issued.length ? '\nYou have '+issued.length+' verified certificate'+(issued.length===1?'':'s')+' here.' : ''),
      issued.length ? issued.map(c=>link('Verify '+c.title,'/verify/'+c.certificateId)) : active.length ? active.slice(0,3).map(courseLink) : [explore],['My progress','How do quizzes work?']);
  }
  if (/payment|paid|deduct|debit|checkout|refund|razorpay|upi|charged|kat gay|pay kar/.test(q)) {
    const state = pass.hasAccess && !pass.hasPass ? 'Your payment for this course is confirmed. Open it to enroll.' : pass.hasPass ? 'Your all-course pass is active. You can enroll in any course.' :
      pass.review?.status==='review'?'Your coordinator payment is awaiting admin approval. Check payment status on your course page.':
      pass.review?.status==='rejected'?'Your request was declined. Open your course for the reason and check with your coordinator.':
      pass.pendingQuote ? 'Your order is awaiting confirmation. Select Check payment status before trying to pay again.' :
      'There is no confirmed pass for this account. '+(pass.ready ? 'Open Explore Courses and select Pay '+price+' to start checkout.' : pass.methods?.coordinator?'Choose Paid to class coordinator after paying your coordinator.':'Online checkout is currently unavailable.');
    return say(state+(/refund|deduct|debit|charged|kat gay/.test(q)?' If you were charged, keep your payment reference for support. Never share your PIN or OTP.':''),[explore],['How do I enroll?','Apply a coupon']);
  }
  if (/price|\bpass\b|cost|\bfees?\b|kitn[ae] (paise|rup|fees)|paisa|pese|599|free|buy|purchase|pay\b|charges|कीमत|फीस/.test(q))
    return say('A single course costs ₹99. The one-time '+price+' pass covers all nine courses. Both include quizzes and a certificate for each course you complete. '+(pass.hasPass?'Your pass is active.':pass.ready?'Choose Pay in Explore Courses.':pass.methods?.coordinator?'Choose Paid to class coordinator if you paid your coordinator.':'You can browse the syllabi for free.'),[explore],['Apply a coupon','Payment status','Certificates']);
  if (/progress|my courses|complete[d]? so far|resume|continue|next (step|lesson)|my score|watched/.test(q)) {
    if (!active.length) return say('You haven’t enrolled yet. Choose a course to start tracking your lectures, watch time and scores.',[explore],[recommend,'How do I enroll?']);
    return say(active.map(c=>c.title+'\n'+c.ended+'/'+c.count+' lectures · '+hours(c.credited??c.watched)+' of '+hours(c.total)+' completed · '+c.submitted+'/'+c.count+' checkpoints · '+c.correct+'/'+c.questions+' correct').join('\n\n'),active.map(courseLink),['Certificates','How do quizzes work?']);
  }
  if (/quiz|checkpoint questions?|lecture questions?|assignment|checkpoint|retake|\btest\b|marks|attempt/.test(q))
    return say('Watch each lecture to the end. A checkpoint opens with two questions. Select an answer for each and submit. You can try again to improve your score. Your best score counts.',focus?[courseLink(focus)]:[explore],['My progress','Certificates']);
  if (/enro[l]|join|access|sign up|register|shuru|start (a |my |the )?course/.test(q))
    return say('Open Explore Courses and choose a title. '+(pass.hasAccess || pass.hasPass?'Your access is active.':'Choose ₹99 for this course or ₹599 for all nine.')+' Select Enroll in course, then start the first lecture.',focus?[courseLink(focus)]:[explore],['Payment status','My progress']);
  if (/not (playing|loading|working)|buffer|video (issue|stuck)|playback|load nahi/.test(q))
    return say('Check that you’re enrolled and signed in. Close other lecture tabs, refresh the course and resume the lecture. Watch to the end to unlock its checkpoint.',focus?[courseLink(focus)]:[explore],['My progress','Payment status']);
  if (/profile|avatar|change (my )?(name|city|goal)|account|log ?out|sign out/.test(q))
    return say('Select your avatar to update your name, background, goal or city in Profile. Save the changes before starting your next scan.',[link('Open profile','/profile')]);
  if (/dark|light mode|theme/.test(q)) return say('Use the moon or sun in the top bar to switch themes. Your choice is saved on this device.');
  if (/\bxp\b|badge|level|achievement/.test(q))
    return say('You have '+(user.xp||0)+' XP. Each 100 XP takes you up a level. Open Achievements to see your badges.',[link('My achievements','/badges')]);
  if (/project|road ?map|90.day|learning plan/.test(q)) {
    const project=user.roadmap?.projects?.find(p=>q.includes(p.title.toLowerCase()));
    return say(project ? 'Start “'+project.title+'” with a small example using '+project.skills.slice(0,2).join(' and ')+'. Compare your first result with the target — '+project.outcome :
      'Open Roadmap Generator, enter a career goal and city, then generate your plan. Use your skill scan to tailor your milestones and projects.',[link('Open roadmap','/roadmap')],['Skill scan',recommend]);
  }
  if (/skill scan|analy[sz]e|skill gap|skill assessment/.test(q))
    return say('In AI Skill Scan, add your background, current skills and career goal. Start the scan to find learning priorities, then use them in your roadmap.',[link('Open skill scan','/analyze')],['My roadmap',recommend]);
  if (/openings|hiring|market intel|jobs|vacanc/.test(q))
    return say('Open Market Intel and select Live openings to see recent listings from employer boards. Use the employer link for the official job description.',[link('Market Intel','/market')],[recommend,'Skill scan']);
  if (q===recommend.toLowerCase() && user.goal && pick) {
    const course=await pick();
    if (course) return say('For your saved goal, I’d start with '+course.title+'. '+course.description,[courseLink(course)],optionsFor(course));
  }
  const pace=q.match(/\b(4|6|8|12)[ -]?weeks?\b/);
  if(pace) {
    if (pace[1]==='6') return say('Choose the six-week study plan to spread the same lectures and quizzes over six weeks.',[link('View six-week plans','/courses?pace=6')],options);
    const choices=courses.filter(c=>String(c.weeks)===pace[1]);
    return say(choices.map(c=>c.title+' · '+hours(c.total)+' · '+c.count+' lectures').join('\n'),choices.map(courseLink),options);
  }
  const personal=/recommend.*course|suggest.*course|course.*for me|my goal|best course/.test(q);
  const inCatalog=/\b(margdarshak|courses?|week|weeks|syllabus|lectures?|videos?|module|topic|programming|coding|finance|financial|investments?|databases?|dbms|sql|java|python|data science|algorithms?|pointers?|arrays?|recursion|stochastics|probability|data structures|c programming)\b/i.test(q);
  const topic=inCatalog ? matches(q.replace(/which margdarshak courses? (helps me practise|could help with a) /,'')) : [];
  const relevant=topic.length ? topic : personal ? matches(user.goal || '') : [];
  if (focus && /this course|this class|this lecture|syllabus|how long|duration|how many|hours/.test(q))
    return say(focus.title+' · Vocational skill development'+'\n'+focus.description+' '+focus.count+' lectures over '+focus.weeks+' weeks ('+hours(focus.total)+').',[courseLink(focus)],optionsFor(focus));
  if (relevant.length) {
    const first=relevant[0], c=first.course;
    const duration=c.lectures.reduce((n,l)=>n+l.duration,0);
    const syllabus=/syllabus|curriculum|topics|contents/.test(q) ? '\n'+c.syllabus.slice(0,3).map(w=>w.name+' · '+w.topic).join('\n')+'\nOpen the course for the full syllabus.' : '';
    return say(c.title+' · Vocational skill development · '+c.weeks+' weeks · '+hours(duration)+'\n'+c.description+syllabus+
      (!syllabus && first.lesson ? '\nTry the lecture “'+first.lesson.title+'”.':''),
      relevant.slice(0,3).map(item=>courseLink(item.course)),optionsFor(c));
  }
  if (/margdarshak course.*(practise|role)/.test(q)) return say('I couldn’t find a close course match. Try a skill in the syllabus or use Skill Scan to identify your learning priorities.',[link('Open skill scan','/analyze'), explore],['Finance','Programming','Python']);
  if (personal) return say('Which subject interests you? I can match a topic to our course syllabi. You can also save a career goal in Profile.',[link('Edit profile','/profile')],['Finance','Programming','Python','Databases']);
  if (/courses?|week|syllabus|hours|lectures?|videos?|duration|offerings|classes|पाठ्यक्रम/.test(q))
    return say('Explore nine vocational skill development courses in programming, data science, databases and finance. The catalog lists every lecture and total watch time. Filter by 4, 8 or 12 weeks, or choose a six-week study pace.',[explore],['Finance courses','Programming courses',recommend]);
  return scope();
}
module.exports={answer,courseGuide,recommend};
