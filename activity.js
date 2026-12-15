// Only record named portal actions. Never pass request bodies, tokens, chat text or answers.
function activityLog(db) {
  if(!db) return async()=>{};
  db.exec(`
    CREATE TABLE IF NOT EXISTS learner_activity (
      id INTEGER PRIMARY KEY, learner TEXT NOT NULL, action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activity_by_learner ON learner_activity(learner,id);
    CREATE TABLE IF NOT EXISTS learner_resets (
      learner TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
    );
  `);
  const save=db.prepare('INSERT INTO learner_activity(learner,action,detail,created_at) VALUES(?,?,?,?)');
  return async (learner,action,detail='')=>{
    await save.run(learner,action,detail,Date.now());
  };
}

// Attach after the course tables are initialized. Transitions from a webhook or
// checkout reconciliation are logged once, even with retries or no active browser.
function trackCourseChanges(db) {
  if(!db)return;
  const timestamp="CAST(strftime('%s','now') AS INTEGER)*1000";
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS track_enrollment AFTER INSERT ON course_enrollments BEGIN
      INSERT INTO learner_activity(learner,action,detail,created_at)
      VALUES(NEW.learner,'Enrolled in a course',NEW.course,${timestamp});
    END;
    CREATE TRIGGER IF NOT EXISTS track_award AFTER INSERT ON course_certificates BEGIN
      INSERT INTO learner_activity(learner,action,detail,created_at)
      VALUES(NEW.learner,'Earned a certificate',NEW.title,${timestamp});
    END;
    CREATE TRIGGER IF NOT EXISTS track_order AFTER INSERT ON course_orders BEGIN
      INSERT INTO learner_activity(learner,action,detail,created_at)
      VALUES(NEW.learner,'Started checkout',NEW.product,${timestamp});
    END;
    CREATE TRIGGER IF NOT EXISTS track_settlement AFTER UPDATE OF status ON course_orders
    WHEN NEW.status != OLD.status AND NEW.status IN ('paid','refunded') BEGIN
      INSERT INTO learner_activity(learner,action,detail,created_at)
      VALUES(NEW.learner,CASE NEW.status WHEN 'paid' THEN 'Payment confirmed' ELSE 'Payment refunded' END,
        NEW.product,${timestamp});
    END;
  `);
}
module.exports={activityLog,trackCourseChanges};
