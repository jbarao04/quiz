// All tunable numbers live here. Change them freely; progress data stays valid.

export const CONFIG = {
  // Questions per test. If the pool is smaller, a test uses every question.
  testSize: 30,

  // Most new (never answered) questions to add to one test.
  newPerTest: 10,

  // Review interval in days for Leitner boxes 1..5 (index 0 = box 1).
  // A question is due when daysSince(lastSeen) >= intervals[box - 1].
  intervals: [0, 1, 3, 7, 21],

  // Wrong answers allowed to pass a full-size test (Bom Condutor style).
  // Smaller tests scale this down: floor(total * passMaxWrong / testSize).
  passMaxWrong: 3,

  // Repo that receives question requests and removal requests as Issues.
  repo: { owner: 'jbarao04', name: 'quiz' },

  labels: { request: 'question-request', remove: 'remove-question' },
};

export const MAX_BOX = CONFIG.intervals.length;
