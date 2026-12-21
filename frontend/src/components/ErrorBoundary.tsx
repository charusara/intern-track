import { AlertTriangle, Compass, Home, RefreshCw } from "lucide-react";
import React from "react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "./EmptyState";
import { Button, PageHeader } from "./ui";

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div>
      <PageHeader
        title="Page not found"
        subtitle="The requested route does not exist or may have moved."
      />
      <EmptyState
        icon={<Compass className="h-5 w-5" aria-hidden="true" />}
        title="Nothing at this address"
        description="Check the URL or return to the Dashboard to continue."
        action={
          <Button variant="primary" onClick={() => navigate("/")}>
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Dashboard
          </Button>
        }
      />
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected error occurred.",
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <PageHeader
          title="Something went wrong"
          subtitle="InternTrack hit a display error. Reload to recover cleanly."
        />
        <EmptyState
          icon={<AlertTriangle className="h-5 w-5 text-danger" aria-hidden="true" />}
          title="Unable to render this view"
          description={this.state.errorMessage}
          action={
            <Button variant="primary" onClick={() => window.location.reload()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reload application
            </Button>
          }
        />
      </div>
    );
  }
}
