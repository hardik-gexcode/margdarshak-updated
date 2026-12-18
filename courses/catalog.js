const legacy = require('./legacy-catalog');
const banks = {
  programming: require('./practice/programming.json'),
  finance: require('./practice/finance.json'),
  data: require('./practice/data.json'),
  probability: require('./practice/probability.json'),
};
const sources = [
  require('./published/106105171.json'), require('./published/110105156.json'),
  require('./published/106106212.json'), require('./published/110105121.json'),
  require('./published/106105191.json'), require('./published/111104089.json'),
  require('./published/106105175.json'), require('./published/110105166.json'),
  require('./published/106106145.json'),
];

const originalQuestions = new Map(legacy.flatMap(c => c.lectures.map(l => [l.id, l.questions])));

// Seed choice ordering by official video ID so retries see the same assignment.
function seededRandom(id) {
  let state = 2166136261;
  for (const char of id) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
function makeCheckpoint(lecture, terms, vocabulary) {
  if (originalQuestions.has(lecture.id)) return originalQuestions.get(lecture.id);
  const random = seededRandom(lecture.id);
  return lecture.concepts.map((key, index) => {
    const concept = terms[key];
    const field = index === 0 ? 'label' : 'scenario';
    const pool = vocabulary.filter(k => !lecture.concepts.includes(k));
    const options = [];
    for (let n = 0; n < 3; n++) {
      const [distractor] = pool.splice(Math.floor(random() * pool.length), 1);
      options.push(terms[distractor][field]);
    }
    const answer = Math.floor(random() * (options.length + 1));
    options.splice(answer, 0, concept[field]);
    const prompt = index === 0 ? concept.scenario + ' Which concept fits this description?'
      : 'Which statement best illustrates ' + concept.label + '?';
    return { prompt, options, answer };
  });
}
// The archive uses the subject and institute prefixes as directory names.
function mediaUrl(source, recording) {
  const [code, file] = recording.includes('/') ? recording.split('/') : [source.split('/').pop(), recording];
  return 'https://media.dev.nptel.ac.in/content/mp4/' + code.slice(0, 3) + '/' + code.slice(3, 6) + '/' + code + '/MP4/' + file;
}

module.exports = sources.map(({ bank, units, ...course }) => {
  const vocabulary = [...new Set(units.flatMap(unit => unit.lectures.flatMap(lecture => lecture.concepts)))];
  return {
    ...course,
    syllabus: units.map(({ name, topic }) => ({ name, topic })),
    lectures: units.flatMap((unit, section) => unit.lectures.map(lecture => ({
      id: lecture.id, title: lecture.title, section,
      // Public durations are lesson time. The media element seeks on the original clock.
      duration: lecture.duration - (lecture.clipStart || 0) - (lecture.trimEnd || 0),
      clipStart: lecture.clipStart || 0,
      mediaUrl: mediaUrl(course.source, lecture.recording),
      ...((lecture.clipEnd || lecture.trimEnd) && { clipEnd: true }),
      ...(lecture.headerCrops && { headerCrops: lecture.headerCrops }),
      ...(lecture.recordingCredit && { recordingCredit: lecture.recordingCredit }),
      questions: makeCheckpoint(lecture, banks[bank], vocabulary),
    }))),
  };
});
