import { Component } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Display';

/** A deploy replaces the hashed files an open tab still points at. */
const isStaleBuild = (error) => /dynamically imported module|importing a module script|Loading chunk/i.test(error?.message || '');

/**
 * Keeps the rest of the app usable when one page crashes. Changing `resetKey` (the current
 * path) clears the error, so navigating away always recovers.
 */
export class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(previous) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleBuild(error);
    return (
      <div role="alert">
        <EmptyState
          icon={stale ? RefreshCw : TriangleAlert}
          title={stale ? 'A new version is available' : 'This page ran into a problem'}
          description={stale ? 'Reload to get the latest version of Veylora.' : 'Your data is safe. Try again, or reload the page if it keeps happening.'}
          action={<Button variant="primary" icon={RefreshCw} onClick={() => window.location.reload()}>Reload page</Button>}
          secondary={stale ? null : <Button onClick={() => this.setState({ error: null })}>Try again</Button>}
        />
      </div>
    );
  }
}
