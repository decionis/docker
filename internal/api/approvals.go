package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
)

// PendingApproval is one decision still waiting on a person: an outcome the
// policy did not approve, with nothing settled against it yet. Fields are
// rendered as the protocol returns them — nothing here re-labels an
// ESCALATE as a REVIEW, or re-scores anything.
type PendingApproval struct {
	EvaluationID  string `json:"evaluation_id"`
	DecisionType  string `json:"decision_type"`
	Outcome       string `json:"outcome"`
	Mode          string `json:"mode"`
	PolicyVersion string `json:"policy_version"`
	// Amount is a number on the cases-backed alias (since 2026-12) and a
	// numeric string on the route it replaced; json.Number reads both and
	// writes the number back out unchanged.
	Amount         *json.Number `json:"amount"`
	Channel        *string      `json:"channel"`
	DossierID      *string      `json:"dossier_id"`
	CreatedAt      string       `json:"created_at"`
	OverrideStatus *string      `json:"override_status"`

	// From the cases API: the case, what the card says about it, when it is
	// due, and where a person decides it. Absent on the legacy route.
	CaseID   string  `json:"case_id,omitempty"`
	Headline string  `json:"headline,omitempty"`
	Reason   string  `json:"reason,omitempty"`
	Deadline *string `json:"deadline,omitempty"`
	Overdue  bool    `json:"overdue,omitempty"`
	OpenURL  string  `json:"open_url,omitempty"`
}

type awaitingApprovalResponse struct {
	OrgID    string            `json:"org_id"`
	Count    int               `json:"count"`
	Awaiting []PendingApproval `json:"awaiting"`
}

// caseCard is the part of a decision card (decionis.delivery.card/1, view
// "card") the extension shows. Core escalations carry the evaluation in
// subject.refs; other owners' cases are shown from the headline alone.
type caseCard struct {
	CaseID   *string `json:"case_id"`
	Status   string  `json:"status"`
	Headline struct {
		Text string `json:"text"`
	} `json:"headline"`
	Reason  string `json:"reason"`
	Subject *struct {
		Type string            `json:"type"`
		Refs map[string]string `json:"refs"`
	} `json:"subject"`
	Links []struct {
		ID  string `json:"id"`
		URL string `json:"url"`
	} `json:"links"`
	Dossier *struct {
		ID string `json:"id"`
	} `json:"dossier"`
	Deadline *string `json:"deadline"`
	Overdue  bool    `json:"overdue"`
}

type casePage struct {
	Cases   []caseCard `json:"cases"`
	Partial bool       `json:"partial"`
}

// ListPendingApprovals reads the cases waiting on a person, earliest
// deadline first (GET /v1/cases?status=pending&sort=deadline, operationId
// listCases). A control plane without the cases API answers 404; the
// extension then reads the deprecated alias it replaced
// (GET /v1/protocol/decisions/awaiting-approval). Both need `decision:read`.
func (c *Client) ListPendingApprovals(ctx context.Context, limit int) ([]PendingApproval, error) {
	if limit <= 0 || limit > 50 {
		limit = 50
	}
	query := url.Values{}
	query.Set("status", "pending")
	query.Set("sort", "deadline")
	query.Set("limit", strconv.Itoa(limit))
	var page casePage
	err := c.getJSON(ctx, "pending cases", c.config.BaseURL+"/v1/cases?"+query.Encode(), 1<<20, &page)
	var statusErr *StatusError
	if errors.As(err, &statusErr) && statusErr.StatusCode == http.StatusNotFound {
		return c.listAwaitingApproval(ctx, limit)
	}
	if err != nil {
		return nil, err
	}
	approvals := make([]PendingApproval, 0, len(page.Cases))
	for _, card := range page.Cases {
		if card.Status != "" && card.Status != "pending" {
			continue
		}
		approvals = append(approvals, card.approval())
	}
	return approvals, nil
}

func (card caseCard) approval() PendingApproval {
	refs := map[string]string{}
	if card.Subject != nil && card.Subject.Refs != nil {
		refs = card.Subject.Refs
	}
	optional := func(key string) *string {
		if value, ok := refs[key]; ok && value != "" {
			return &value
		}
		return nil
	}
	approval := PendingApproval{
		EvaluationID:   refs["evaluation_id"],
		DecisionType:   refs["decision_type"],
		Outcome:        refs["outcome"],
		Mode:           refs["mode"],
		PolicyVersion:  refs["policy_version"],
		Channel:        optional("channel"),
		DossierID:      optional("dossier_id"),
		CreatedAt:      refs["created_at"],
		OverrideStatus: optional("override_status"),
		Headline:       card.Headline.Text,
		Reason:         card.Reason,
		Deadline:       card.Deadline,
		Overdue:        card.Overdue,
	}
	if card.CaseID != nil {
		approval.CaseID = *card.CaseID
	}
	if approval.DecisionType == "" && card.Subject != nil {
		approval.DecisionType = card.Subject.Type
	}
	if approval.DossierID == nil && card.Dossier != nil && card.Dossier.ID != "" {
		id := card.Dossier.ID
		approval.DossierID = &id
	}
	if amount, ok := refs["amount"]; ok {
		if _, err := strconv.ParseFloat(amount, 64); err == nil {
			number := json.Number(amount)
			approval.Amount = &number
		}
	}
	for _, link := range card.Links {
		if link.ID == "open" && httpsURL(link.URL) {
			approval.OpenURL = link.URL
			break
		}
	}
	return approval
}

// httpsURL admits only absolute https links: the UI opens this in the
// user's browser.
func httpsURL(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Scheme == "https" && parsed.Host != ""
}

func (c *Client) listAwaitingApproval(ctx context.Context, limit int) ([]PendingApproval, error) {
	query := url.Values{}
	query.Set("org_id", c.config.OrgID)
	query.Set("limit", strconv.Itoa(limit))
	requestURL := c.config.BaseURL + "/v1/protocol/decisions/awaiting-approval?" + query.Encode()

	var response awaitingApprovalResponse
	if err := c.getJSON(ctx, "awaiting approval", requestURL, 1<<20, &response); err != nil {
		return nil, err
	}
	return response.Awaiting, nil
}
