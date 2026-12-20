import { Component } from 'react'

// A crash in one screen must never leave a blank page: show a plain
// message and a way back instead.
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.error('BookVoice screen error:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="mx-auto w-full max-w-xl px-5 py-16 text-center">
        <h1 className="font-serif text-3xl font-bold">Something went wrong opening that.</h1>
        <p className="mt-3 text-muted">Your books and progress are saved on this device. Go back and try again.</p>
        <button
          onClick={() => {
            this.setState({ error: null })
            this.props.onBack?.()
          }}
          className="mt-6 inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink"
        >
          Back to library
        </button>
      </main>
    )
  }
}
