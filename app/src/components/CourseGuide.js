import {Link} from 'react-router-dom';

export default function CourseGuide({guide,plan=false}) {
  if(!guide) return null;
  const {course,description,syllabus,weeks,hours,choices}=guide;
  const phases=['Learn the foundations','Practise with examples','Review and finish'];
  return <section className="card course-guide" aria-live="polite">
    <div className="eye">From the Margdarshak catalog</div>
    <p>Live AI guidance is unavailable. {course?'Here’s a syllabus match for your details.':'We couldn’t find a close subject match. Explore these courses or try a different goal.'}</p>
    {course && <>
      <h3><Link to={course.to}>{course.label}</Link></h3>
      <p>{description} {weeks} weeks · {hours} of lectures</p>
      {plan ? <ol>{phases.map((phase,i)=>{
        const start=Math.floor(i*weeks/3), end=Math.floor((i+1)*weeks/3);
        return <li key={phase}><strong>Days {i*30+1}–{(i+1)*30} · {phase}</strong>
          <p>Cover {end===start+1?'week '+end:'weeks '+(start+1)+'–'+end} of the course. Start with {syllabus[start]}.</p>
          <p>{['Take notes and complete each lecture’s quiz.','Create a small worked example using the topics in these weeks.','Finish all checkpoints and review your completed hours and quiz score.'][i]}</p>
        </li>;
      })}</ol> : <><strong>Topics to start with</strong><ul>{syllabus.slice(0,3).map((t,i)=><li key={i}>{t}</li>)}</ul></>}
    </>}
    {choices.length>0 && <div><strong>Other courses</strong>{choices.map(c=><Link key={c.to} to={c.to}>{c.label}</Link>)}</div>}
  </section>;
}
