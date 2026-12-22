const {learnerId}=require('./learner-id');
const {priceFor}=require('./pricing');
const catalog=[...require('./catalog'),...require('./legacy-catalog')];
const titles=new Map(catalog.map(c=>[c.id.replace(/^nptel-/,''),c.title]));
function titleFor(product){
  return product==='all'?'All-course pass':titles.get(product.replace(/^nptel-/,''))||'Course access';
}

function install(db){
  db.exec(`CREATE TABLE IF NOT EXISTS course_receipts (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL UNIQUE REFERENCES course_orders(order_id),
    issued_at INTEGER NOT NULL, confirmed_at INTEGER,
    recipient TEXT NOT NULL, title TEXT, price INTEGER NOT NULL
  );`);
}

// Called inside the transaction that changes the order to paid. Prices and
// learner names must survive later changes to the catalog and profile.
async function issue(db,order,confirmedAt){
  if(order.amount<=0||order.channel==='coupon')return;
  const price=order.coupon?priceFor(order.product):order.amount;
  const issued=await db.prepare(`INSERT INTO course_receipts(order_id,issued_at,confirmed_at,recipient,title,price)
    VALUES(?,?,?,COALESCE((SELECT name FROM users WHERE id=?),'Learner'),?,?)
    ON CONFLICT(order_id) DO NOTHING RETURNING seq,issued_at`).get(order.order_id,confirmedAt,confirmedAt,order.learner,
      titleFor(order.product),Math.max(price,order.amount));
  if(issued)return numberOf({...issued,mode:order.mode});
}

// Older captures have no confirmation time. Never use checkout start as payment time.
// Only a recorded approval or gateway payment qualifies for a historical receipt.
function includeExisting(db){
  db.exec(`INSERT INTO course_receipts(order_id,issued_at,confirmed_at,recipient,price)
    SELECT o.order_id,CAST(strftime('%s','now') AS INTEGER)*1000,o.reviewed_at,u.name,
      CASE WHEN o.coupon='' THEN o.amount ELSE max(o.amount,CASE WHEN o.product='all' THEN 59900 ELSE 9900 END) END
    FROM course_orders o JOIN users u ON u.id=o.learner
    WHERE o.status='paid' AND o.amount>0 AND (
      (o.channel='coordinator' AND o.reviewed_at IS NOT NULL AND o.reviewed_by IS NOT NULL)
      OR (o.channel IN ('gateway','gateway_qr') AND o.payment_id IS NOT NULL))
    AND NOT EXISTS(SELECT 1 FROM course_receipts r WHERE r.order_id=o.order_id)
    ORDER BY COALESCE(o.reviewed_at,o.created_at),o.order_id;`);
}

function numberOf(row){
  // Indian financial year starts on 1 April, in IST. The sequence never resets.
  const date=new Date(row.issued_at+330*60000);
  const year=date.getUTCFullYear()-(date.getUTCMonth()<3?1:0);
  const yy=y=>String(y).slice(-2);
  return (row.mode==='test'?'TEST-':'')+'MD-'+yy(year)+yy(year+1)+'-'+String(row.seq).padStart(6,'0');
}
const fields=`SELECT r.*,o.mode,o.product,o.amount,o.coupon,o.status,o.learner,o.channel,
    o.payment_id,o.coordinator,o.reference,o.reviewed_by
  FROM course_receipts r JOIN course_orders o ON o.order_id=r.order_id`;
function describe(row,office){
  return {number:numberOf(row),issuedAt:row.issued_at,amount:row.amount,status:row.status,
    title:row.title||titleFor(row.product),method:row.channel==='coordinator'?'Cash via class coordinator':
      row.channel==='gateway_qr'?'UPI QR via Razorpay':'Razorpay checkout',
    ...(office?{learner:row.learner,recipient:row.recipient,learnerId:learnerId(row.learner),
      approvedBy:row.reviewed_by,paymentId:row.payment_id}:{} )};
}
async function forProduct(db,mode,learner,product){
  const row=await db.prepare(fields+` WHERE o.mode=? AND o.learner=? AND o.status='paid'
    AND o.product IN (?,'all') ORDER BY (o.product=?) DESC,r.seq DESC LIMIT 1`).get(mode,learner,product,product);
  return row?describe(row,false):null;
}

// Mounted after the corresponding authentication middleware. The client
// cannot request an office layout through a learner endpoint.
function routes(router,db,mode,office=false){
  router.get('/receipts',async(req,res)=>{
    const q=office?String(req.query.q||'').trim().slice(0,100):'';
    const offset=office?Math.max(0,Math.min(parseInt(req.query.offset,10)||0,10000000)):0;
    const args=[mode];
    let where=" WHERE o.mode=? AND o.status IN ('paid','refunded')";
    if(!office){where+=' AND o.learner=?';args.push(req.user.id);}
    if(q){
      const seq=/^(?:TEST-)?MD-\d{4}-(\d{6,15})$/i.exec(q)?.[1];
      if(seq){where+=' AND r.seq=?';args.push(Number(seq));}
      else{
        where+=" AND (instr(lower(r.recipient),lower(?)) OR instr(lower(o.payment_id),lower(?)) OR CAST(r.seq AS TEXT)=?)";
        args.push(q,q,q.replace(/^0+/,''));
      }
    }
    const rows=await db.prepare(fields+where+' ORDER BY r.seq DESC'+(office?' LIMIT 21 OFFSET ?':'')).all(...args,...(office?[offset]:[]));
    const result=office?rows.slice(0,20):rows;
    res.json({rows:result.map(r=>describe(r,office)).filter(r=>!/^(?:TEST-)?MD-\d{4}-/i.test(q)||r.number===q.toUpperCase()),more:office&&rows.length>20});
  });
  router.get('/receipts/:number.pdf',async(req,res)=>{
    const number=req.params.number;
    const match=/^(?:TEST-)?MD-\d{4}-(\d{6,15})$/.exec(number);
    const row=match&&await db.prepare(fields+` WHERE r.seq=? AND o.mode=? AND o.status IN ('paid','refunded')`
      +(office?'':' AND o.learner=?')).get(Number(match[1]),mode,...(office?[]:[req.user.id]));
    if(!row||numberOf(row)!==number)return res.status(404).json({error:'Receipt unavailable.'});
    const data={...row,...describe(row,office),learnerId:learnerId(row.learner)};
    const pdf=await require('./receipt-pdf').render(data,office);
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
      .attachment(number+(office?'-office':'')+'.pdf').send(pdf);
  });
}

module.exports={install,issue,includeExisting,numberOf,forProduct,routes};
