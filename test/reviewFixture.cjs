module.exports = {
  steps: [
    'Read the local search index.',
    'Filter the entries by title.',
    'Run the regression tests and the validation procedure.',
  ],
  report: {
    testResult: 'passed',
    constraints: 'The four saved records did not change.',
    edgeCases: 'The empty index returned zero entries.',
    definitionOfDone: 'The title filter returned one matching book.',
    validationProcedure: 'The search suite passed both tests in 300 ms.',
    rollbackStrategy: 'Recovery was not necessary.',
    criteria: [
      'The title query returned one book.',
      'All four records kept their original values.',
    ],
  },
}
