import { useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import type { QuizQuestion } from '../types';

export function Quiz({ questions }: { questions: QuizQuestion[] }) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>(questions.map(() => null));
  const [done, setDone] = useState(false);

  const q = questions[idx];
  const answered = picked !== null;
  const correct = picked === q.answer;
  const score = answers.reduce<number>((acc, a, i) => acc + (a === questions[i].answer ? 1 : 0), 0);

  const pick = (i: number) => {
    if (answered) return;
    setPicked(i);
    const next = [...answers];
    next[idx] = i;
    setAnswers(next);
  };

  const goNext = () => {
    if (idx < questions.length - 1) {
      setIdx(idx + 1);
      setPicked(answers[idx + 1]);
    } else {
      setDone(true);
    }
  };

  const restart = () => {
    setIdx(0);
    setPicked(null);
    setAnswers(questions.map(() => null));
    setDone(false);
  };

  if (done) {
    return (
      <div className="quiz-card quiz-done">
        <div className="quiz-done-score">
          {score}
          <span>/ {questions.length}</span>
        </div>
        <h4>{score === questions.length ? '全部答对，这一页真的拿下了。' : '不错，回头再看看没答对的那道题。'}</h4>
        <p>能用自己的话把刚才的实验讲给别人听，比记住术语更重要。</p>
        <button type="button" className="lbtn lbtn-primary" onClick={restart}>
          <RotateCcw size={14} /> 再做一次
        </button>
      </div>
    );
  }

  return (
    <div className="quiz-card">
      <div className="quiz-head">
        <div className="quiz-dots">
          {questions.map((_, i) => (
            <span
              key={i}
              className={`quiz-dot ${i === idx ? 'is-current' : ''} ${
                answers[i] !== null ? (answers[i] === questions[i].answer ? 'is-ok' : 'is-no') : ''
              }`}
            />
          ))}
        </div>
        <span className="quiz-count">
          第 {idx + 1} / {questions.length} 题
        </span>
      </div>
      <h4 className="quiz-q">{q.q}</h4>
      <div className="quiz-options">
        {q.options.map((opt, i) => {
          const isPicked = picked === i;
          const isAnswer = q.answer === i;
          let cls = '';
          if (answered) {
            if (isAnswer) cls = 'is-correct';
            else if (isPicked) cls = 'is-wrong';
            else cls = 'is-dim';
          }
          return (
            <button type="button" key={i} className={`quiz-opt ${cls}`} onClick={() => pick(i)} disabled={answered}>
              <span className="quiz-opt-key">{String.fromCharCode(65 + i)}</span>
              <span className="quiz-opt-text">{opt}</span>
              {answered && isAnswer && (
                <span className="quiz-opt-mark ok">
                  <Check size={15} />
                </span>
              )}
              {answered && isPicked && !isAnswer && (
                <span className="quiz-opt-mark no">
                  <X size={15} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className={`quiz-explain ${correct ? 'is-ok' : 'is-no'}`}>
          <div className="quiz-explain-title">{correct ? '答对了！' : '再想一步：'}</div>
          <p>{q.explain}</p>
          <button type="button" className="lbtn lbtn-primary" onClick={goNext}>
            {idx < questions.length - 1 ? '下一题' : '查看结果'}
          </button>
        </div>
      )}
    </div>
  );
}
