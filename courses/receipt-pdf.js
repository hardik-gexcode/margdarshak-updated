const {operator,email}=require('../search');

function assets(){
  if(!process.env.VERCEL && !require('node:fs').existsSync(require('node:path').join(__dirname,'receipt-assets.json')))
    return require('../scripts/receipt-assets').sourceAssets();
  const bundle=require('./receipt-assets.json');
  return Object.fromEntries(Object.entries(bundle).map(([k,v])=>[k,Buffer.from(v,'base64')]));
}
const {logo,...fonts}=assets();
const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric'});
const time=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true});
const money=paise=>'₹'+(paise/100).toFixed(2);
const small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function words(n){
  if(n<20)return small[n];
  if(n<100)return tens[Math.floor(n/10)]+(n%10?'-'+small[n%10]:'');
  const unit=n>=100000?[100000,'lakh']:n>=1000?[1000,'thousand']:[100,'hundred'];
  return words(Math.floor(n/unit[0]))+' '+unit[1]+(n%unit[0]?' and '+words(n%unit[0]):'');
}
function amountWords(paise){
  const r=Math.floor(paise/100),p=paise%100;
  const value=[r?words(r)+(r===1?' rupee':' rupees'):'',p?words(p)+(p===1?' paisa':' paise'):''].filter(Boolean).join(' and ');
  return value.charAt(0).toUpperCase()+value.slice(1)+' only';
}

function draw(doc,r,office){
  const navy='#10345C',ink='#112C46',grey='#445C74',rule='#D2DFE8',blue='#125996';
  const left=43,width=doc.page.width,right=width-left;
  const cash=r.channel==='coordinator',qr=r.channel==='gateway_qr',refunded=r.status==='refunded';
  const clean=s=>String(s??'').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\s]+/g,' ').trim();
  function parts(value,size,face,spacing=0){
    return clean(value).split(/([\u0900-\u097f₹]+)/u).filter(Boolean).map(s=>{
      const f=/[\u0900-\u097f₹]/u.test(s)?'indic':face;
      const w=doc.font(f).fontSize(size).widthOfString(s,{characterSpacing:spacing});
      return {s,f,w};
    });
  }
  function text(x,y,value,size=10,face='normal',color=ink,align=false,limit=right-left,spacing=0){
    const runs=parts(value,size,face,spacing);
    const full=runs.reduce((sum,p)=>sum+p.w,0);
    const scale=full>limit?limit/full:1;
    if(align)x-=full*scale;
    for(const p of runs){
      doc.font(p.f).fontSize(size*scale).fillColor(color).text(p.s,x,y,{lineBreak:false,baseline:'alphabetic',characterSpacing:spacing*scale});
      x+=p.w*scale;
    }
  }
  function block(x,y,value,limit,size,dy,maxLines=2,face='bold'){
    const rows=[];
    let current='';
    const measure=s=>parts(s,size,face).reduce((sum,p)=>sum+p.w,0);
    for(const word of clean(value).split(' ')){
      if(current&&measure(current+' '+word)>limit&&rows.length<maxLines-1){rows.push(current);current='';}
      current+=(current?' ':'')+word;
    }
    if(current)rows.push(current);
    rows.forEach((line,i)=>text(x,y+i*dy,line,size,face,ink,false,limit));
  }
  const tag=(x,y,s,end=false,color='#566F85')=>text(x,y,s.toUpperCase(),8,'bold',color,end,200,.96);
  const line=(x,y,x2,y2,color=rule,w=.65)=>doc.lineWidth(w).moveTo(x,y).lineTo(x2,y2).stroke(color);
  const box=(x,y,w,h,col)=>doc.rect(x,y,w,h).fill(col);
  box(0,0,width*.68,4,navy);
  box(width*.68,0,width*.17,4,'#FB8C15');
  box(width*.85,0,width*.15,4,'#4F993E');
  const k=168/979;
  doc.save().rect(left-2,27,173,57).clip().image(logo,left-55*k,29-250*k,{width:1600*k}).restore();
  text(left,101,operator,10,'bold',navy);
  tag(right,47,office?'Office copy':'Learner copy',true,navy);
  if(r.mode==='test'){
    text(right,69,'TEST MODE',11,'bold','#9B480D',true);
    text(right,86,'Simulation only. No payment was made.',9,'normal',grey,true);
  }else{
    text(right,70,'www.marg-darshak.com',10,'bold',blue,true);
    text(right,88,email,9.4,'normal',grey,true);
  }
  line(left,119,right,119,navy,1.05);
  text(left,161,'Payment Receipt',27,'serif',navy);
  const color=refunded?'#A3371B':'#006B4E';
  doc.circle(right-83,153,7).lineWidth(1.1).stroke(color);
  if(refunded)line(right-87,153,right-79,153,color,1.2);
  else doc.moveTo(right-86.5,153).lineTo(right-84,155.4).lineTo(right-79.7,150.7).lineWidth(1.2).stroke(color);
  text(right,157,refunded?'Refunded':'Paid in full',12,'bold',color,true);
  text(left,188,'Receipt no.',10,'normal',grey);
  text(left+62,188,r.number,11.6,'bold');
  text(right-82,188,'Issued',10,'normal',grey,true);
  text(right,188,date.format(r.issued_at),10.6,'bold',ink,true);
  line(left,207,right,207);
  tag(left,232,'Learner');
  tag(321,232,'Payment method');
  const name=clean(r.recipient)||'Learner';
  if(name.length>30)block(left,246,name,240,9.6,12);
  else text(left,254,name,14,'bold',ink,false,240);
  text(321,254,r.method,12.3,'bold',ink,false,230);
  text(left,275,'Learner ID   '+r.learnerId,9.7,'normal',grey);
  if(r.confirmed_at)text(321,275,'Confirmed on '+date.format(r.confirmed_at)+' at '+time.format(r.confirmed_at)+' IST',9.4,'normal',grey,false,231);
  line(298,225,298,278);
  box(left,302,right-left,33,navy);
  for(const [x,label] of [[55,'Course access'],[370,'Fee'],[453,'Discount'],[right-12,'Paid (INR)']])tag(x,322,label,x!==55,'#FFFFFF');
  block(55,350,r.title,232,11,14);
  text(55,383,r.product==='all'?'Access to all nine courses':'Single course   /   Course ID '+r.product,9.2,'normal',grey,false,236);
  for(const [x,v] of [[370,r.price],[453,r.price-r.amount],[right-12,r.amount]])text(x,361,money(v),11,'bold',ink,true,73);
  if(r.coupon){
    const discount=(r.price-r.amount)*100/r.price;
    text(453,379,r.coupon+(Number.isInteger(discount)?' ('+discount+'%)':''),8.5,'normal',grey,true,143);
  }
  line(left,396,right,396);
  box(left,397,right-left,83,'#EFF5FA');
  tag(55,421,'Amount in words');
  block(55,442,amountWords(r.amount),224,10.2,16);
  text(351,432,refunded?'Refunded':'Total paid',11.4,'bold',navy);
  text(right-12,433,money(r.amount),19.1,'bold',navy,true);
  text(351,458,refunded?'Net paid':'Balance due',10,'normal',grey);
  text(right-12,458,money(0),10.4,'bold',grey,true);
  line(left,480,right,480);
  text(left,517,office?'Office record':'Payment details',14.3,'bold',navy);
  line(left,530,right,530);
  const rows=cash?[['Class coordinator',r.coordinator],['Class / reference',r.reference||'Not supplied']]:
    [['Razorpay payment ID',r.payment_id],[qr?'QR reference':'Order ID',r.order_id]];
  if(cash&&office)rows.push(['Approved by',r.reviewed_by],['Request ID',r.order_id]);
  else rows.push(['Confirmation',cash?'Approved by a Margdarshak administrator':'Payment captured by Razorpay']);
  if(!cash&&office&&r.coupon)rows.push(['Coupon applied',r.coupon]);
  rows.forEach(([key,value],i)=>{
    const y=551+24*i;
    text(left,y,key,10,'normal',grey);
    if(clean(value).length>55)block(193,y-4,value,right-193,8.6,10);
    else text(193,y,value,9.9,'bold',ink,false,right-193);
  });
  line(left,638,right,638);
  text(left,664,operator,11,'bold',navy);
  text(left,683,refunded?'This payment has been refunded in full. The original receipt number is retained for your records.':
    'This computer-generated receipt acknowledges payment for the course access listed above.',9.9,'normal',grey);
  text(left,699,'This payment receipt is not a GST tax invoice.',9.6,'normal',grey);
  for(let n=0;n<16;n++){
    const t=n/15;
    doc.moveTo(0,744+12*t).bezierCurveTo(188,693+95*t,325,821-120*t,width,729+18*t).lineWidth(.5).stroke(n===9?'#FFB359':'#C6DFED');
  }
  text(left,784,'For payment queries, include receipt number '+r.number+' in your email.',9.4,'normal',grey);
  text(left,804,email,10,'bold',blue);
  text(right,804,'www.marg-darshak.com',10,'bold',blue,true);
  doc.link(left,791,163,18,'mailto:'+email+'?subject=Payment%20receipt%20'+r.number);
  doc.link(right-132,791,132,18,'https://www.marg-darshak.com/');
}

async function render(record,office){
  // PDFKit's fontkit dependency is ESM-only. Vercel disables require(ESM).
  const {default:PDFDocument}=await import('pdfkit');
  const doc=new PDFDocument({size:'A4',margin:0,font:null,info:{
    Author:operator,Title:'Payment receipt '+record.number+(office?' | Office copy':' | Learner copy'),
    CreationDate:new Date(record.issued_at)
  }});
  for(const [name,buffer] of Object.entries(fonts))doc.registerFont(name,buffer);
  const chunks=[];
  return new Promise((resolve,reject)=>{
    doc.on('error',reject);
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    draw(doc,record,office);
    doc.end();
  });
}

// Check the actual render path without issuing a number or storing a document.
async function check(){
  const pdf=await render({number:'INTERNAL-CHECK',mode:'test',issued_at:0,recipient:'PDF जाँच',
    title:'Render check',product:'all',price:100,amount:100,channel:'coordinator'},true);
  if(pdf.toString('ascii',0,5)!=='%PDF-'||!pdf.subarray(-16).includes('%%EOF'))
    throw Error('Incomplete PDF render');
  return true;
}
module.exports={render,amountWords,check};
