import { Component } from 'react'
import CopyDetailsButton from './CopyDetailsButton.jsx'
import Icon from './Icon.jsx'

/**
 * Catches rendering errors in a page so one bug cannot blank the whole app.
 * Your projects are saved on disk, so reloading or going back is always safe.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[cineflow] page error', error, info?.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const details = { message: String(error?.message ?? error), stack: String(error?.stack ?? '').split('\n').slice(0, 8).join('\n'), page: window.location.hash }
    return (
      <div className="boot" role="alert">
        <div className="boot__card">
          <Icon name="alert" size={26} />
          <h2>Something went wrong on this page</h2>
          <p>
            Your projects and media are saved in the project folder, so nothing is lost. Reload the page or go back to the dashboard.
          </p>
          <p className="muted small mono">{details.message}</p>
          <div className="boot__actions">
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              <Icon name="refresh" size={16} />
              Reload
            </button>
            <a className="btn" href="#/" onClick={() => this.setState({ error: null })}>
              Dashboard
            </a>
            <CopyDetailsButton details={details} />
          </div>
        </div>
      </div>
    )
  }
}
