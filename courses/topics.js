const courseTopics={
  '106105171':'Flowcharts and pseudocode | C syntax | Control flow | Arrays and strings | Recursion | Pointers | Dynamic memory allocation',
  '110105156':'Time value of money | Financial statements | Valuation | Risk and return | Capital budgeting | Capital structure',
  '106106212':'Python fundamentals | NumPy arrays | Data analysis with pandas | Visualization | Regression | Classification',
  '110105121':'Financial systems | Banking | Money markets | Capital markets | Financial instruments | Risk management',
  '106105191':'Java fundamentals | Classes and objects | Inheritance | Interfaces | Exceptions | Multithreading | Java applications',
  '111104089':'Random variables | Probability distributions | Conditional expectation | Stochastic processes | Financial applications',
  '106105175':'Relational databases | SQL | Database design | Normalization | Transactions | Indexing and query processing',
  '110105166':'Investment objectives | Risk and return | Portfolio theory | Asset pricing | Equity and fixed income | Performance evaluation',
  '106106145':'Python fundamentals | Lists and dictionaries | Sorting | Recursion | Data structures | Algorithm design',
};
const topicsFor=c=>courseTopics[c.id.replace(/^nptel-/,'')] || c.description || c.subject || '';

module.exports={topicsFor};
