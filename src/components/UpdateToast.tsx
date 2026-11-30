import { useDeploymentUpdate } from "../lib/hooks";

export function UpdateToast() {
  const { stale, dismiss } = useDeploymentUpdate();
  if (!stale) return null;

  return (
    <div className="update-toast" role="status">
      <span className="update-dot" />
      <span>A new NexiumFN build is live.</span>
      <button className="btn btn-primary btn-xs" type="button" onClick={() => window.location.reload()}>
        Reload
      </button>
      <button className="icon-btn" type="button" onClick={dismiss} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
