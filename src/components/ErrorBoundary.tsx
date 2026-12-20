import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

/**
 * Last-resort UI when a render error escapes every component. Financial data
 * lives in the cloud, so reloading is safe; the error message shown here is
 * intentionally generic and never includes amounts or notes.
 */
export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Only log the error name/message and component stack shape; do not send
    // user financial data anywhere.
    console.error('[FamilyBudget] render error', {
      name: error?.name,
      message: error?.message,
      componentStack: info?.componentStack
    })
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="login-screen">
        <div className="login-card" role="alert">
          <div className="login-mark">¥</div>
          <h1>页面出错了</h1>
          <p className="login-subtitle">
            账本数据保存在云端，不会因页面错误丢失。请重新加载后再试。
          </p>
          <button
            className="primary-button"
            type="button"
            onClick={() => window.location.reload()}
          >
            重新加载
          </button>
        </div>
      </div>
    )
  }
}
