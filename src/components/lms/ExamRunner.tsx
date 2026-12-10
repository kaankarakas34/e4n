import { useEffect, useState } from 'react';
import { Card, CardContent } from '../../shared/Card';
import { Button } from '../../shared/Button';
import type { HeadlessLmsExamCreditStatus } from '../../api/api';
import { CheckCircle, XCircle } from 'lucide-react';

export interface ExamRunnerQuestion {
    id: string;
    question_text: string;
    options: string[];
    multiple?: boolean;
}

export type ExamRunnerAnswers = Record<string, string | string[]>;

export interface ExamRunnerExam {
    id: string;
    title: string;
    pass_score: number;
    questions: ExamRunnerQuestion[];
}

export interface ExamRunnerResult {
    score: number;
    passed: boolean;
    pass_score: number;
    creditStatus?: HeadlessLmsExamCreditStatus;
}

const examCreditLabel = {
    earned: '1 saat CEU kaydedildi.',
    recorded: 'Bu sınavın CEU kredisi daha önce kaydedilmiş.',
    review: 'Önceki CEU kaydı kontrol edilmeli.',
} satisfies Record<HeadlessLmsExamCreditStatus, string>;

export function ExamCreditStatus({ status, className, announce = false }: {
    status: HeadlessLmsExamCreditStatus; className?: string; announce?: boolean;
}) {
    return <span className={className} role={announce ? 'status' : undefined}>{examCreditLabel[status]}</span>;
}

interface ExamRunnerProps {
    exam: ExamRunnerExam;
    /** Sends answers to the server; the returned result is the only score shown. */
    onSubmit: (answers: ExamRunnerAnswers) => Promise<ExamRunnerResult>;
    onComplete: (result: ExamRunnerResult) => void;
    onCancel: () => void;
    timing?: { deadline: number; draftKey: string; restarting: boolean; onRestart: () => void };
}

function remainingSeconds(deadline: number) {
    return Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
}

function storedDraft(exam: ExamRunnerExam, key?: string): { question: number; answers: ExamRunnerAnswers } {
    if (key) {
        try {
            const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null');
            if (draft && Number.isInteger(draft.question) && draft.question >= 0 && draft.question < exam.questions.length) {
                const answers: ExamRunnerAnswers = {};
                for (const question of exam.questions) {
                    const selected = draft.answers?.[question.id];
                    if (question.multiple && Array.isArray(selected)) {
                        answers[question.id] = question.options.filter(option => selected.includes(option));
                    } else if (!question.multiple && typeof selected === 'string' && question.options.includes(selected)) {
                        answers[question.id] = selected;
                    }
                }
                return { question: draft.question, answers };
            }
        } catch { /* Start with a blank draft if browser storage is unavailable. */ }
    }
    return { question: 0, answers: {} };
}

export function ExamRunner({ exam, onSubmit, onComplete, onCancel, timing }: ExamRunnerProps) {
    const [draft] = useState(() => storedDraft(exam, timing?.draftKey));
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(draft.question);
    const [answers, setAnswers] = useState(draft.answers);
    const [result, setResult] = useState<ExamRunnerResult | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const deadline = timing?.deadline;
    const draftKey = timing?.draftKey;
    const [seconds, setSeconds] = useState(deadline === undefined ? null : () => remainingSeconds(deadline));
    const expired = seconds === 0;

    useEffect(() => {
        if (deadline === undefined || result || expired) return;
        const timer = window.setInterval(() => setSeconds(remainingSeconds(deadline)), 250);
        return () => window.clearInterval(timer);
    }, [deadline, result, expired]);

    useEffect(() => {
        if (!draftKey) return;
        try {
            if (result || expired) sessionStorage.removeItem(draftKey);
            else sessionStorage.setItem(draftKey, JSON.stringify({ question: currentQuestionIndex, answers }));
        } catch { /* The server still tracks the attempt if browser storage is unavailable. */ }
    }, [draftKey, result, expired, currentQuestionIndex, answers]);

    const questions = exam.questions || [];
    const currentQuestion = questions[currentQuestionIndex];
    const currentAnswer = currentQuestion && answers[currentQuestion.id];
    const hasAnswer = Array.isArray(currentAnswer) ? currentAnswer.length > 0 : Boolean(currentAnswer);

    const handleOptionSelect = (option: string) => {
        if (!currentQuestion || submitting || expired) return;
        setAnswers(prev => {
            if (!currentQuestion.multiple) return { ...prev, [currentQuestion.id]: option };
            const previous = prev[currentQuestion.id];
            const selected = Array.isArray(previous) ? previous : [];
            return {
                ...prev,
                [currentQuestion.id]: selected.includes(option) ? selected.filter(item => item !== option) : [...selected, option],
            };
        });
    };

    const finishExam = async () => {
        if (submitting) return;
        if (deadline !== undefined && remainingSeconds(deadline) === 0) {
            setSeconds(0);
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            const submitted = Object.fromEntries(Object.entries(answers).filter(([, answer]) => !Array.isArray(answer) || answer.length > 0));
            setResult(await onSubmit(submitted));
        } catch {
            setError('Sınav sonucu kaydedilemedi. Cevaplarınız korunuyor; tekrar gönderebilirsiniz.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleNext = () => {
        if (currentQuestionIndex < questions.length - 1) setCurrentQuestionIndex(prev => prev + 1);
        else void finishExam();
    };

    if (result) {
        return (
            <Card className="max-w-2xl mx-auto mt-8">
                <CardContent className="p-8 text-center">
                    {result.passed
                        ? <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-4" />
                        : <XCircle className="h-16 w-16 text-red-500 mx-auto mb-4" />}
                    <h2 className="text-2xl font-bold text-gray-900 mb-2">
                        {result.passed ? 'Tebrikler! Sınavı Geçtiniz.' : 'Üzgünüz, Sınavdan Kaldınız.'}
                    </h2>
                    <div className="text-4xl font-bold bg-gray-100 p-4 rounded-lg inline-block my-4">
                        {result.score} Puan
                    </div>
                    <p className="text-gray-600 mb-6">Geçme Notu: {result.pass_score}</p>
                    {result.creditStatus && <ExamCreditStatus status={result.creditStatus}
                        announce className="mb-5 block text-sm font-medium text-slate-800" />}
                    <div className="flex justify-center gap-4">
                        <Button onClick={() => onComplete(result)} variant={result.passed ? 'default' : 'outline'}>
                            {result.passed ? 'Tamamla' : 'Kapat'}
                        </Button>
                        {!result.passed && (
                            <Button disabled={timing?.restarting}
                                onClick={timing?.onRestart ?? (() => { setResult(null); setCurrentQuestionIndex(0); setAnswers({}); })}>
                                Tekrar Dene
                            </Button>
                        )}
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (timing && expired && !submitting) {
        return <div className="space-y-3 p-4 sm:p-6">
            <p role="alert" className="text-sm font-semibold text-slate-900">Sınav süresi doldu.</p>
            <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={timing.restarting} onClick={timing.onRestart}>Yeni deneme başlat</Button>
                <Button type="button" variant="outline" onClick={onCancel}>Kursa dön</Button>
            </div>
        </div>;
    }

    if (!currentQuestion) {
        return <div className="p-8 text-center text-gray-500">Bu sınavda henüz soru bulunmuyor.</div>;
    }

    return (
        <div className="max-w-3xl mx-auto py-8 px-4">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 break-words text-xl font-bold text-gray-800">{exam.title}</h2>
                <span className="text-sm font-medium bg-indigo-100 text-indigo-800 px-3 py-1 rounded-full">
                    Soru {currentQuestionIndex + 1} / {questions.length}
                </span>
                {seconds !== null && <span role="timer" aria-live="off" className="text-sm font-semibold tabular-nums text-slate-800">
                    Kalan süre {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </span>}
            </div>

            <Card>
                <CardContent className="p-6">
                    <h3 className="text-lg font-medium text-gray-900 mb-6">{currentQuestion.question_text}</h3>

                    {currentQuestion.multiple && <p className="mb-3 text-sm text-slate-700">Doğru seçeneklerin tümünü işaretleyin.</p>}
                    <div className="space-y-3" role={currentQuestion.multiple ? 'group' : 'radiogroup'} aria-label="Cevap seçenekleri">
                        {currentQuestion.options?.map((opt, idx) => {
                            const selected = Array.isArray(currentAnswer) ? currentAnswer.includes(opt) : currentAnswer === opt;
                            if (currentQuestion.multiple) return <label key={idx}
                                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${selected ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}`}>
                                <input type="checkbox" className="mt-1 size-4 shrink-0 accent-indigo-600" checked={selected}
                                    disabled={submitting || expired} onChange={() => handleOptionSelect(opt)} />
                                <span className="min-w-0 break-words text-slate-700">{opt}</span>
                            </label>;
                            return (
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    key={idx}
                                    onClick={() => handleOptionSelect(opt)}
                                    className={`w-full text-left p-4 border rounded-lg transition-all ${selected
                                        ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500'
                                        : 'border-gray-200 hover:bg-gray-50'}`}
                                >
                                    <span className="flex items-center">
                                        <span className={`h-4 w-4 rounded-full border flex items-center justify-center mr-3 ${selected ? 'border-indigo-600' : 'border-gray-400'}`}>
                                            {selected && <span className="h-2 w-2 rounded-full bg-indigo-600" />}
                                        </span>
                                        <span className="text-gray-700">{opt}</span>
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}

                    <div className="mt-8 flex justify-between">
                        <Button
                            variant="ghost"
                            onClick={() => { if (currentQuestionIndex > 0) setCurrentQuestionIndex(prev => prev - 1); }}
                            disabled={currentQuestionIndex === 0 || submitting || expired}
                        >
                            Önceki
                        </Button>
                        <div className="flex gap-2">
                            <Button variant="ghost" onClick={onCancel} disabled={submitting}>İptal</Button>
                            <Button
                                onClick={handleNext}
                                disabled={!hasAnswer || submitting || expired}
                                className="bg-indigo-600 text-white hover:bg-indigo-700"
                            >
                                {submitting ? 'Gönderiliyor...' : currentQuestionIndex === questions.length - 1 ? 'Sınavı Bitir' : 'Sonraki'}
                            </Button>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
