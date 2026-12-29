module.exports = {
  objective: 'Keep search results available.',
  technical: 'Read the local index.',
  decision: 'Use the existing index.',
  reason: 'The project already stores it.',
  alternative: 'Rebuild the index on each search.',
  rules: 'Do not send queries to a server.',
  designCriteria: 'Keep the native search box.',
  files: 'src/store.ts',
  affectedTasks: 'Review search and index loading.',
  changes: 'None',
  tests: 'Search an empty index and a populated index.',
}
