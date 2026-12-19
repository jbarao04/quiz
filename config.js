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

  // Round mode: questions per round, and how many of them may be new.
  roundSize: 15,
  newPerRound: 5,

  // Most new questions introduced per day across all rounds.
  newPerDay: 20,

  // Answers needed in a day to reach the daily goal (answers, not XP).
  dailyGoal: 100,

  // Streak freezes: most you can hold, and one is earned every N-day streak.
  maxFreezes: 2,
  freezeEvery: 7,

  // Days of daily history kept.
  historyDays: 400,

  // Chance a correct answer is a critical hit (bonus XP).
  critChance: 1 / 8,

  // Chance a finished round drops a chest, the share of chests holding a freeze, and the chest XP range [min, max].
  chestChance: 1 / 5,
  chestFreezeShare: 0.25,
  chestXp: [50, 150],

  // XP awards.
  xp: {
    base: 10, // correct answer
    hard: 5, // extra for a question you got wrong before
    comboCap: 10, // max combo bonus
    practice: 2, // correct answer repeated the same day
    roundDone: 20, // finishing a round
    perfectRound: 50, // round with no mistakes
    examCorrect: 5, // correct answer in an exam
    examPractice: 2, // exam answer already earned today
    examPass: 50, // passing an exam
    examPerfect: 150, // perfect exam
  },

  // Repo that receives question requests and removal requests as Issues.
  repo: { owner: 'jbarao04', name: 'quiz' },

  labels: { request: 'question-request', remove: 'remove-question' },
};

export const MAX_BOX = CONFIG.intervals.length;
