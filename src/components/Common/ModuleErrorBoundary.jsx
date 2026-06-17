import { Component } from "react";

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
  }

  componentDidUpdate(prevProps) {
    if (prevProps.moduleKey !== this.props.moduleKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <section className="panel route-error-panel" role="alert">
          <div className="panel-heading">
            <div>
              <span>Module unavailable</span>
              <h2>{this.props.moduleKey} could not render</h2>
            </div>
            <span className="status-pill amber">Retry available</span>
          </div>
          <p className="muted-copy">The route stayed open, but this module hit a client-side rendering error. Try again or move to another workspace section.</p>
          <button className="small-action" type="button" onClick={() => this.setState({ error: null })}>Retry module</button>
        </section>
      );
    }
    return this.props.children;
  }
}
