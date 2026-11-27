import { Component, ReactNode, ErrorInfo } from "react";

interface Props {
  children: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
}

class SilentErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(_error: Error): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }

    console.warn("[SilentErrorBoundary] Captured error:", error.message);
  }

  render() {
    if (this.state.hasError) {
      return null; // Renderizar nada silenciosamente
    }

    return this.props.children;
  }
}

export default SilentErrorBoundary;