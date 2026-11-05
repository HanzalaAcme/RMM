import { Component } from "react";

const chunkReloadKey = "rmm:last-failed-module-chunk";

function failedChunkIdentity(error) {
  const message = String(error?.message || "");
  if (!/Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .+ failed/i.test(message)) return null;
  return message.match(/https?:\/\/[^\s)]+\.js\b/)?.[0] || message;
}

export function shouldReloadFailedChunk(error, storage, now = Date.now()) {
  const identity = failedChunkIdentity(error);
  if (!identity || !storage) return false;
  try {
    const previous = JSON.parse(storage.getItem(chunkReloadKey) || "null");
    if (previous?.identity === identity && now - previous.at < 5 * 60_000) return false;
    storage.setItem(chunkReloadKey, JSON.stringify({ identity, at: now }));
    return true;
  } catch {
    return false;
  }
}

export default class ModuleErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error("Module render failed", {
      module: this.props.moduleKey,
      message: error?.message || "Unknown render error"
    });
    if (shouldReloadFailedChunk(error, window.sessionStorage)) {
      (this.props.reloadPage || (() => window.location.reload()))();
    }
  }

  componentDidUpdate(prevProps) {
    if (prevProps.moduleKey !== this.props.moduleKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      const chunkFailed = Boolean(failedChunkIdentity(this.state.error));
      return (
        <section className="panel route-error-panel" role="alert">
          <div className="panel-heading">
            <div>
              <span>Module unavailable</span>
              <h2>{this.props.moduleKey} could not render</h2>
            </div>
            <span className="status-pill amber">{chunkFailed ? "Refresh required" : "Retry available"}</span>
          </div>
          <p className="muted-copy">{chunkFailed ? "A newer application release is available. Reload to open this module." : "The route stayed open, but this module hit a client-side rendering error. Try again or move to another workspace section."}</p>
          <button className="small-action" type="button" onClick={() => chunkFailed ? (this.props.reloadPage || (() => window.location.reload()))() : this.setState({ error: null })}>{chunkFailed ? "Reload application" : "Retry module"}</button>
        </section>
      );
    }
    return this.props.children;
  }
}
