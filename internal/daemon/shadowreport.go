package daemon

import (
	"context"
	"net/http"

	"github.com/decionis/docker/internal/api"
)

// ShadowReporter reads the workspace's shadow report. Kept apart from
// WorkspaceReader so existing fakes stay valid.
type ShadowReporter interface {
	GetShadowReport(ctx context.Context, days, limit int) (*api.ShadowReport, error)
}

// handleShadowReport says, path by path, what turning enforcement on would
// change, with Decionis's recommendation for each. It reports; it never
// turns anything on.
func (d *Daemon) handleShadowReport(w http.ResponseWriter, r *http.Request) {
	d.mu.Lock()
	client := d.client
	d.mu.Unlock()
	if client == nil {
		writeError(w, http.StatusPreconditionRequired, "not_connected", "Connect to Decionis first.")
		return
	}
	reporter, ok := client.(ShadowReporter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "not_supported", "This connection cannot read the shadow report.")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), upstreamTimeout)
	defer cancel()

	report, err := reporter.GetShadowReport(ctx, 30, 10)
	if err != nil {
		d.logger.Info("shadow report unavailable")
		writeError(w, http.StatusBadGateway, "upstream_unreachable",
			"The shadow report could not be read.")
		return
	}
	writeJSON(w, http.StatusOK, report)
}
