import { useMemo, useEffect, useState } from "react";

import { ArrowRight, RotateCcw } from "lucide-react";

import UploadArea from "./components/UploadArea";
import ProgressIndicator from "./components/ProgressIndicator";
import StatsSummary from "./components/StatsSummary";
import QuestionList from "./components/QuestionList";
import SideBySideView from "./components/SideBySideView";

import { useAssessment } from "./hooks/useAssessment";

type View = "upload" | "processing" | "result";

export default function Workflow({ resume }: { resume?: string }) {
  const [questionPaper, setQuestionPaper] = useState<File | null>(null);

  const [answerSheet, setAnswerSheet] = useState<File | null>(null);

  const [view, setView] = useState<View>(
    resume
      ? "processing"
      : /^#result\/[a-f0-9-]{36}$/i.test(window.location.hash)
        ? "processing"
        : "upload",
  );

  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(
    null,
  );

  const {
    assessment,
    processStatus,
    result,
    loading,
    processing,
    error,
    upload,
    process,
    stopPolling,
    reset,
  } = useAssessment();

  useEffect(() => {
    if (result && window.location.hash === "#result/" + result.assessmentId)
      setView("result");
  }, [result]);

  useEffect(() => {
    if (resume) void process(resume, false);
  }, [resume]);

  const selectedQuestion = useMemo(
    () =>
      result?.questions.find(
        (question) => question.questionId === selectedQuestionId,
      ) ??
      result?.questions[0] ??
      null,
    [result, selectedQuestionId],
  );

  const canStart =
    Boolean(questionPaper && answerSheet) && !loading && !processing;

  const handleCreate = async () => {
    if (!questionPaper || !answerSheet) {
      return;
    }

    try {
      const created = await upload(questionPaper, answerSheet);

      setView("processing");

      await process(created.id);
    } catch {
      // The hook reports upload errors alongside the selected files.
    }
  };

  const handleViewResults = () => {
    if (result?.questions.length) {
      setSelectedQuestionId(result.questions[0].questionId);
    }

    window.location.hash = "result/" + result?.assessmentId;
    setView("result");
  };

  const handleNewAssessment = () => {
    stopPolling();

    setQuestionPaper(null);

    setAnswerSheet(null);

    setSelectedQuestionId(null);

    setView("upload");

    window.location.hash = "new";
    reset();
  };

  const isRateLimited = processStatus?.status === "rate_limited";

  return (
    <div className="workflow">
      {resume && error && <a href="#assessments">Back to assessments</a>}
      {view === "upload" && (
        <>
          <UploadArea
            questionPaper={questionPaper}
            answerSheet={answerSheet}
            onQuestionPaperChange={setQuestionPaper}
            onAnswerSheetChange={setAnswerSheet}
            disabled={loading || processing}
          />

          {error && (
            <p role="alert" className="notice warning-notice">
              {error}
            </p>
          )}
          <p>
            Documents are stored on the server. Gemini, DeepSeek and Groq
            process assessment content. Remove student identifiers before
            uploading.
          </p>
          <div className="create-row">
            <div>
              <span>
                {questionPaper && answerSheet
                  ? "Both documents are ready."
                  : "Upload both PDFs to continue."}
              </span>
            </div>

            <button
              type="button"
              className="primary-button"
              disabled={!canStart}
              onClick={handleCreate}
            >
              {loading ? (
                <>
                  <span className="button-spinner" />
                  Creating...
                </>
              ) : (
                <>
                  Analyze assessment
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </div>
        </>
      )}
      {view === "processing" && (
        <section className="processing-page">
          <div className="section-heading">
            <div>
              <span className="eyebrow">
                Assessment{" "}
                {assessment?.id ? `#${assessment.id.slice(0, 8)}` : ""}
              </span>

              <h1>Processing your assessment</h1>

              <p>
                You can stay on this screen while tickedai handles each stage.
              </p>
            </div>

            <button
              type="button"
              className="ghost-button"
              onClick={handleNewAssessment}
            >
              <RotateCcw size={16} />
              New assessment
            </button>
          </div>

          <ProgressIndicator status={processStatus} error={error} />

          {isRateLimited && (
            <div className="notice warning-notice">
              An AI provider has temporarily rate-limited this assessment. Your
              extraction checkpoint is preserved, so processing can be resumed
              later.
            </div>
          )}

          {error && assessment && !processing && (
            <button
              type="button"
              className="primary-button"
              onClick={() => void process(assessment.id)}
            >
              Resume assessment
            </button>
          )}

          {result && (
            <div className="processing-complete">
              <div>
                <span>Evaluation complete</span>

                <strong>
                  {result.summary.obtainedMarks}/{result.summary.totalMarks}{" "}
                  marks
                </strong>
              </div>

              <button
                type="button"
                className="primary-button"
                onClick={handleViewResults}
              >
                View full results
                <ArrowRight size={18} />
              </button>
            </div>
          )}
        </section>
      )}

      {view === "result" && result && (
        <section className="result-page">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Teacher review</span>

              <h1>Evaluation results</h1>

              <p>A question-by-question breakdown of the AI evaluation.</p>
            </div>

            <button
              type="button"
              className="ghost-button"
              onClick={handleNewAssessment}
            >
              <RotateCcw size={16} />
              New assessment
            </button>
          </div>

          {result.questions.some((q) => q.mappingStatus === "ambiguous") && (
            <p className="notice">
              Check ambiguous matches against the original paper. They do not
              contribute to the score.
            </p>
          )}
          {result.summary.choiceNotes?.map((note) => (
            <p key={note} className="notice">
              {note}
            </p>
          ))}
          {result.reviewAnswers?.length > 0 && (
            <section className="notice warning-notice">
              <strong>
                Provisional score. Review {result.reviewAnswers.length} ungraded
                response(s).
              </strong>
              {result.reviewAnswers.map((answer) => (
                <details key={answer.id}>
                  <summary>
                    Answer sheet pages {answer.pages.join(", ")}
                  </summary>
                  <p style={{ whiteSpace: "pre-wrap" }}>{answer.text}</p>
                </details>
              ))}
            </section>
          )}

          <StatsSummary result={result} />

          <div className="result-layout">
            <aside className="results-sidebar">
              <div className="sidebar-title">
                <div>
                  <span className="eyebrow">Questions</span>

                  <strong>{result.questions.length} total</strong>
                </div>

                <span>{result.summary.percentage}%</span>
              </div>

              <QuestionList
                questions={result.questions}
                selectedQuestionId={
                  selectedQuestionId ?? result.questions[0]?.questionId ?? null
                }
                onSelectQuestion={setSelectedQuestionId}
              />
            </aside>

            <div className="result-main">
              <SideBySideView question={selectedQuestion} />
            </div>
          </div>
        </section>
      )}

      {!result && view === "result" && (
        <section className="empty-state">
          <h2>Results are not available yet.</h2>
        </section>
      )}
    </div>
  );
}
