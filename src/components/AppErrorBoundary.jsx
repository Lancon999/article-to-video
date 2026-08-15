import {Component} from 'react';

export class AppErrorBoundary extends Component {
  state = {error: null};
  static getDerivedStateFromError(error) { return {error}; }
  componentDidCatch(error, info) { console.error('[UI ERROR]', error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="fatal-error"><h1>Có lỗi khi hiển thị trình chỉnh sửa.</h1><p>Dự án đã lưu vẫn an toàn trên máy.</p><button onClick={() => window.location.reload()}>Tải lại giao diện</button></main>;
  }
}
