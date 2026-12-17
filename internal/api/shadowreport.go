package api

import (
	"context"
	"net/url"
	"strconv"
)

// ShadowPath is one action path's shadow traffic and Decionis's
// recommendation for it, as the shadow report returns them.
type ShadowPath struct {
	PathKey        string  `json:"path_key"`
	WorkflowKey    *string `json:"workflow_key"`
	DecisionType   string  `json:"decision_type"`
	Total          int     `json:"total"`
	WouldAllow     int     `json:"would_allow"`
	WouldBlock     int     `json:"would_block"`
	WouldEscalate  int     `json:"would_escalate"`
	ReviewRequired int     `json:"review_required"`
	NonAllowRate   float64 `json:"non_allow_rate"`
	LastSeenAt     string  `json:"last_seen_at"`
	// Recommendation is CANDIDATE_FOR_ENFORCEMENT, REVIEW_POLICY_BOUNDARY
	// or COLLECT_MORE_TRAFFIC; passed through as returned.
	Recommendation string `json:"recommendation"`
}

// ShadowReport is the part of the shadow report the extension shows: the
// window, how much shadow traffic it covers, and each path's recommendation.
type ShadowReport struct {
	WindowDays        int          `json:"window_days"`
	Since             string       `json:"since"`
	ShadowEvaluations int          `json:"shadow_evaluations"`
	Paths             []ShadowPath `json:"paths"`
}

type shadowReportResponse struct {
	WindowDays int    `json:"window_days"`
	Since      string `json:"since"`
	Summary    struct {
		ShadowEvaluations int `json:"shadow_evaluations"`
	} `json:"summary"`
	CandidateEnforcementPaths []ShadowPath `json:"candidate_enforcement_paths"`
}

// GetShadowReport calls GET /v1/protocol/shadow-reports (operationId
// listShadowReports): what enforcement would change on this workspace's
// shadow traffic, path by path. Needs `decision:read` and a VIEWER role.
func (c *Client) GetShadowReport(ctx context.Context, days, limit int) (*ShadowReport, error) {
	if days < 1 || days > 365 {
		days = 30
	}
	if limit < 1 || limit > 100 {
		limit = 10
	}
	query := url.Values{}
	query.Set("org_id", c.config.OrgID)
	query.Set("days", strconv.Itoa(days))
	query.Set("limit", strconv.Itoa(limit))

	var response shadowReportResponse
	if err := c.getJSON(ctx, "shadow report", c.config.BaseURL+"/v1/protocol/shadow-reports?"+query.Encode(), 1<<20, &response); err != nil {
		return nil, err
	}
	paths := response.CandidateEnforcementPaths
	if paths == nil {
		paths = []ShadowPath{}
	}
	return &ShadowReport{
		WindowDays:        response.WindowDays,
		Since:             response.Since,
		ShadowEvaluations: response.Summary.ShadowEvaluations,
		Paths:             paths,
	}, nil
}
