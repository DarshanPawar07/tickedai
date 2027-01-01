import { useCallback, useEffect, useRef, useState } from "react";
import {
  createAssessment,
  getAssessmentResult,
  getProcessStatus,
  startAssessmentProcessing,
} from "../api/assessmentApi";
import type { AssessmentResult, ProcessStatus } from "../types";
import {
  clearSavedAssessmentId,
  getSavedAssessmentId,
  saveAssessmentId,
} from "../stores/assessmentStore";

interface State {
  assessment: { id: string } | null;
  processStatus: ProcessStatus | null;
  result: AssessmentResult | null;
  loading: boolean;
  processing: boolean;
  error: string | null;
}

const initial: State = {
  assessment: null,
  processStatus: null,
  result: null,
  loading: false,
  processing: false,
  error: null,
};

export function useAssessment() {
  const [state, setState] = useState(initial);
  const [savedId, setSavedId] = useState(getSavedAssessmentId);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stopPolling = useCallback(() => {
    generation.current++;
    clearTimeout(timer.current);
  }, []);
  useEffect(() => stopPolling, [stopPolling]);

  function reset() {
    stopPolling();
    clearSavedAssessmentId();
    setSavedId(null);
    setState(initial);
  }

  async function upload(questionPaper: File, answerSheet: File) {
    stopPolling();
    setState({ ...initial, loading: true });
    try {
      const assessment = await createAssessment(questionPaper, answerSheet);
      saveAssessmentId(assessment.id);
      setSavedId(assessment.id);
      setState({ ...initial, assessment });
      return assessment;
    } catch (error) {
      setState({
        ...initial,
        error: error instanceof Error ? error.message : "Upload failed.",
      });
      throw error;
    }
  }

  async function process(id: string, start = true) {
    stopPolling();
    const run = generation.current;
    setState({ ...initial, assessment: { id }, processing: true });

    function fail(error: unknown) {
      if (run !== generation.current) return;
      const message =
        error instanceof Error ? error.message : "Processing failed.";
      setState((prev) => ({ ...prev, processing: false, error: message }));
    }

    async function poll() {
      try {
        const status = await getProcessStatus(id);
        if (run !== generation.current) return;
        setState((prev) => ({ ...prev, processStatus: status }));
        if (status.status === "created") {
          throw new Error("Ready to start. Resume to begin processing.");
        }
        if (status.status === "failed" || status.status === "rate_limited") {
          throw new Error(status.message || "Assessment processing stopped.");
        }
        if (status.status === "completed") {
          const result = await getAssessmentResult(id);
          if (run === generation.current) {
            setState((prev) => ({ ...prev, processing: false, result }));
          }
          return;
        }
        timer.current = setTimeout(poll, 2500);
      } catch (error) {
        fail(error);
      }
    }

    try {
      if (start) await startAssessmentProcessing(id);
      if (run === generation.current) await poll();
    } catch (error) {
      fail(error);
    }
  }

  useEffect(() => {
    // A bookmarked result must never trigger a paid provider request.
    const id = window.location.hash.match(/^#result\/([a-f0-9-]{36})$/i)?.[1];
    if (!id) return;
    const run = generation.current;
    setState({ ...initial, assessment: { id }, loading: true });
    getAssessmentResult(id)
      .then((result) => {
        if (run !== generation.current) return;
        if (result.status !== "completed")
          throw new Error("This assessment is still incomplete.");
        setState({ ...initial, assessment: { id }, result });
      })
      .catch((error) => {
        if (run === generation.current)
          setState({ ...initial, assessment: { id }, error: error.message });
      });
  }, []);

  return { ...state, savedId, upload, process, stopPolling, reset };
}
