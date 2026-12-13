import React from 'react';

interface Props {
  children: React.ReactNode;
  label: string;
}

interface State {
  error: Error | null;
}

/**
 * Contains failures from a single tab. Without a boundary, a throw during render
 * unmounts the entire React tree and the user sees a blank page — which is what
 * happened on machines where WebGL could not initialise.
 */
export class TabErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[TabErrorBoundary]', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="studio3d-wrap">
          <div className="studio3d-fallback">
            <h3>{this.props.label} 加载失败</h3>
            <p className="studio3d-fallback-msg">{this.state.error.message}</p>
            <p>
              其他功能不受影响，可以切换到别的标签页继续使用。如果反复出现，请把上面这行报错信息反馈出来。
            </p>
            <button
              className="btn btn-sm"
              style={{ marginTop: 12 }}
              onClick={() => this.setState({ error: null })}
            >
              重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
