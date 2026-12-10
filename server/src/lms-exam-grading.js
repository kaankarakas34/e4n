export function gradeLmsExam(questions, answers, passScore) {
  let earnedScore = 0;
  let totalScore = 0;
  for (const question of questions) {
    const weight = Number(question.score) || 10;
    totalScore += weight;
    const answer = answers[question.id];
    if (answer === undefined || answer === null) continue;
    const stored = question.correct_answers;
    const correctAnswers = Array.isArray(stored) ? stored
      : typeof stored === 'string' ? JSON.parse(stored || '[]') : [stored];
    if (question.answer_mode === 'all') {
      const selected = new Set(Array.isArray(answer) ? answer.map(option => option.trim()) : []);
      if (selected.size === correctAnswers.length && correctAnswers.every(correct => selected.has(correct.trim()))) earnedScore += weight;
    } else if (correctAnswers.some(correct => String(correct).trim() === String(answer).trim())) {
      earnedScore += weight;
    }
  }
  const score = Math.round((earnedScore / totalScore) * 100);
  return { score, passed: score >= (Number(passScore) || 60) };
}
