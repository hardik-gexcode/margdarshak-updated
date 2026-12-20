// Each course table has a unique (learner,course) key. Only a new row earns points.
const rewards=[
  {table:'course_enrollments',id:'course_enrolled',xp:20,name:'First step',icon:'📚',desc:'Enroll in a course'},
  {table:'course_certificates',id:'course_completed',xp:100,name:'Finisher',icon:'🎓',desc:'Earn a course certificate'}
];
function install(db){
  if(!db)return;
  db.exec('CREATE TABLE IF NOT EXISTS course_reward_versions(id TEXT PRIMARY KEY);');
  for(const {table,id,xp} of rewards){
    // Both the one-time backfill and new inserts update XP, level and badge together.
    const credit=count=>`UPDATE users SET xp=coalesce(xp,0)+${xp}*${count},
      level=1+CAST((coalesce(xp,0)+${xp}*${count})/100 AS INTEGER),
      badges=CASE WHEN EXISTS(SELECT 1 FROM json_each(coalesce(badges,'[]')) WHERE value='${id}')
        THEN badges ELSE json_insert(coalesce(badges,'[]'),'$[#]','${id}') END`;
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS reward_${id} AFTER INSERT ON ${table} BEGIN
        ${credit(1)} WHERE id=NEW.learner;
      END;
      CREATE TRIGGER IF NOT EXISTS backfill_${id} AFTER INSERT ON course_reward_versions
        WHEN NEW.id='${id}' BEGIN
        ${credit('(SELECT count(*) FROM '+table+' WHERE learner=users.id)')} WHERE id IN (SELECT learner FROM ${table});
      END;
      INSERT OR IGNORE INTO course_reward_versions(id) VALUES('${id}');
    `);
  }
}
module.exports={install,badges:rewards.map(({table,...badge})=>badge)};
