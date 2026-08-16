export default function JdOptimizationResult({
  result,
  versions = [],
  requisitionMode = false,
  selectedRequisition,
  busyAction = "",
  formatDate,
  onApply,
  onSaveVersion,
  onOpenRequisition,
  onCopy,
  onDismiss,
  onRevert
}) {
  if (!result) return null;

  return (
    <div className="jd-optimizer-result" tabIndex={-1}>
      <div className="jd-result-meta">
        <span className="status-pill green">{result.provider_mode}</span>
        <span>{result.prompt_version}</span>
        <span>{formatDate(result.generated_at)}</span>
        <span>AI-assisted Job Description optimization - recruiter review required</span>
      </div>
      <div className="jd-comparison-grid">
        <article>
          <span>Original</span>
          <h3>{result.original.title}</h3>
          <p>{result.original.summary}</p>
          <div className="tag-row">{(result.original.must_have_skills || []).map((skill) => <em key={skill}>{skill}</em>)}</div>
        </article>
        <article>
          <span>Optimized</span>
          <h3>{result.optimized.title}</h3>
          <p>{result.optimized.summary}</p>
          <div className="tag-row">{(result.optimized.must_have_skills || []).map((skill) => <em key={skill}>{skill}</em>)}</div>
        </article>
      </div>
      <div className="jd-insight-grid">
        <div><h3>Clarity issues</h3>{(result.optimized.clarity_issues || []).map((item) => <span key={item}>{item}</span>)}</div>
        <div><h3>Bias / exclusionary wording</h3>{(result.optimized.bias_risks || []).map((item) => <span key={item}>{item}</span>)}</div>
        <div><h3>Missing information</h3>{(result.optimized.missing_information || []).map((item) => <span key={item}>{item}</span>)}</div>
        <div><h3>Job-board formatting</h3>{(result.optimized.formatting_recommendations || []).map((item) => <span key={item}>{item}</span>)}</div>
      </div>
      <div className="jd-localization-note">
        <strong>Localization / Arabic readiness</strong>
        <p>{result.optimized.localization_note}</p>
      </div>
      <div className="jd-result-actions">
        {requisitionMode && selectedRequisition && (
          <>
            <button className="primary-button" type="button" disabled={busyAction === "jd-apply"} onClick={onApply}>
              Apply optimized content
            </button>
            <button type="button" onClick={onSaveVersion}>Save Job Description version</button>
            <button type="button" onClick={onOpenRequisition}>Open requisition</button>
          </>
        )}
        <button type="button" onClick={onCopy}>Copy optimized content</button>
        <button type="button" onClick={onDismiss}>Dismiss result</button>
        <button type="button" onClick={onRevert}>Revert to original</button>
      </div>
      {versions.length > 0 && (
        <div className="jd-version-list">
          <h3>Saved JD versions</h3>
          {versions.slice(0, 4).map((version) => (
            <span key={version.id}>{formatDate(version.created_at)} - {version.provider_mode} - {version.created_by_name || "System"}</span>
          ))}
        </div>
      )}
    </div>
  );
}
