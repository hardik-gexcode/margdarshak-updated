// IDs follow the lecture order in the linked NPTEL syllabi. Durations are the
// published video lengths in seconds. Checkpoints are authored by Margdarshak.
function question(prompt, options, answer) {
  return { prompt, options, answer };
}

function lecture(id, title, duration, questions) {
  return { id, title, duration, questions };
}

const databaseSource = {
  source: 'https://nptel.ac.in/courses/106105175',
  sourceTitle: 'Data Base Management System',
  faculty: 'Partha Pratim Das & Samiran Chattopadhyay',
  institute: 'IIT Kharagpur',
};

module.exports = [
  {
    id: 'algorithms-with-python', title: 'Algorithms with Python', subject: 'Programming',
    description: 'Build three ways to find a greatest common divisor, then set up Python to try them yourself.',
    source: 'https://nptel.ac.in/courses/106106145',
    sourceTitle: 'Programming, Data Structures and Algorithms Using Python',
    faculty: 'Madhavan Mukund', institute: 'Chennai Mathematical Institute', unit: 'Week 1',
    lectures: [
      lecture('9MmC_uGjBsM', 'Algorithms and programming · Simple GCD', 1648, [
        question('What is the greatest common divisor of 18 and 24?', ['3', '6', '12', '18'], 1),
        question('Which test establishes that d is a common divisor of m and n?', ['d is smaller than both', 'm + n is divisible by d', 'Both m and n leave zero remainder when divided by d'], 2),
      ]),
      lecture('Bc__4fV94lE', 'Improving the naïve GCD algorithm', 832, [
        question('For two positive integers, where can a downward search for their GCD start?', ['At their sum', 'At the smaller integer', 'At their product'], 1),
        question('Why can the downward search stop at the first common divisor?', ['All larger candidates have already been ruled out', 'Every common divisor is prime', 'The two inputs are equal'], 0),
      ]),
      lecture('TURlDFwVeEs', 'Euclid’s algorithm for GCD', 1435, [
        question('Which pair has the same GCD as (84, 30) after one remainder step?', ['(30, 54)', '(84, 24)', '(30, 24)'], 2),
        question('In Euclid’s algorithm, if a % b equals zero and b is positive, what is the GCD?', ['0', 'b', 'a + b'], 1),
      ]),
      lecture('Muzbm6FFS90', 'Downloading and installing Python', 1282, [
        question('What does the Python interactive prompt let you do?', ['Run Python expressions as you enter them', 'Install an operating system', 'Convert every program into a website'], 0),
        question('Which file would you normally pass to the Python interpreter to run a saved script?', ['lesson.png', 'lesson.csv', 'lesson.py'], 2),
      ]),
    ],
  },
  {
    ...databaseSource, unit: 'Week 1', id: 'relational-foundations',
    title: 'Relational database foundations', subject: 'Data management',
    description: 'Explore how a DBMS organizes shared data, then model records, attributes, and keys as relations.',
    lectures: [
      lecture('SkT7jhPAQOE', 'Database systems · Course overview', 1701, [
        question('Which task is a DBMS designed to support?', ['Editing camera footage', 'Storing and querying shared structured data', 'Compiling a device driver'], 1),
        question('Which example describes a database application?', ['A student records system that stores enrollments', 'A screen brightness control', 'A CPU temperature sensor alone'], 0),
      ]),
      lecture('OWX4RvijwLw', 'Introduction to DBMS · Part 1', 1770, [
        question('What can happen when separate files keep independent copies of the same address?', ['They automatically stay synchronized', 'Storage needs fall to zero', 'Updates can leave the copies inconsistent'], 2),
        question('Which DBMS feature helps multiple users update data safely at once?', ['Font rendering', 'Concurrency control', 'File compression alone'], 1),
      ]),
      lecture('rrG7azSlyWI', 'Introduction to DBMS · Part 2', 1922, [
        question('What is the schema of a database?', ['Its current row count', 'The description of its structure', 'Its latest backup'], 1),
        question('Which level describes how records are actually stored?', ['Physical level', 'View level', 'User interface level'], 0),
      ]),
      lecture('DRSog3SA4-Y', 'The relational model · Part 1', 2037, [
        question('What is a tuple in a relation?', ['A row', 'A column name', 'The database server'], 0),
        question('In Student(roll_number, name), which term describes name?', ['Tuple', 'Relation instance', 'Attribute'], 2),
      ]),
      lecture('UodHyVywy5c', 'The relational model · Part 2', 1751, [
        question('What must a candidate key do?', ['Contain all columns', 'Uniquely identify a tuple with no redundant attributes', 'Sort rows alphabetically'], 1),
        question('Which constraint links an enrollment to a valid student record?', ['A display format', 'A column alias', 'A foreign key'], 2),
      ]),
    ],
  },
  {
    ...databaseSource, unit: 'Week 2', id: 'querying-with-sql',
    title: 'Querying data with SQL', subject: 'Database querying',
    description: 'Write queries to filter, combine, and summarize records, then explore intermediate SQL.',
    lectures: [
      lecture('w1XdPholzWY', 'Introduction to SQL · Part 1', 1782, [
        question('Which SQL statement defines a new table?', ['SELECT', 'CREATE TABLE', 'UPDATE'], 1),
        question('What does SELECT name FROM Student return?', ['The name column for the rows in Student', 'Only students named Student', 'All tables in the database'], 0),
      ]),
      lecture('ywUn5qNmxNo', 'Introduction to SQL · Part 2', 1986, [
        question('Which clause keeps only rows satisfying a condition?', ['ORDER BY', 'FROM', 'WHERE'], 2),
        question('Which query returns distinct department names?', ['SELECT ALL dept FROM Staff', 'SELECT DISTINCT dept FROM Staff', 'SELECT dept FROM Staff ORDER BY dept'], 1),
      ]),
      lecture('fsDBUDKC_iM', 'Introduction to SQL · Part 3', 1907, [
        question('Which expression counts all rows in a group?', ['COUNT(*)', 'SUM(*)', 'AVG(*)'], 0),
        question('Which clause filters groups after aggregation?', ['FROM', 'ORDER BY', 'HAVING'], 2),
      ]),
      lecture('A0h9DFU0xEc', 'Intermediate SQL · Part 1', 1985, [
        question('What does a left outer join preserve?', ['Only unmatched right rows', 'All rows of the left input', 'Only matching rows'], 1),
        question('Which test finds a missing SQL value?', ['IS NULL', '= NULL', '= 0'], 0),
      ]),
      lecture('xACa5cEeUBg', 'Intermediate SQL · Part 2', 1972, [
        question('What defines an ordinary SQL view?', ['A stored query describing the rows and columns to expose', 'A backup of every table', 'A new database server'], 0),
        question('What does a NOT NULL constraint require?', ['All values must be distinct', 'Every value must be positive', 'An explicit non-null value in that column'], 2),
      ]),
    ],
  },
];
