package httpserver

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"newpress.local/newpress/internal/auth"
	"newpress.local/newpress/internal/community"
	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/feedback"
	"newpress.local/newpress/internal/shop"
)

func TestDocsHubCommunityAndFeedbackWorkflow(t *testing.T) {
	s, h, users, _, ownerCookie, owner := newPersistentAdminTestServer(t)
	s.themes, s.config.ActiveTheme = docsHubTheme(t), "docshub"
	docsHubSeedServices(t, s, owner.UserID)
	_, readerCookie, reader := createAndLoginTestUser(t, users, owner, "docs-collaborator", "docs-collaborator@example.test", "学习伙伴", "subscriber")
	sequence := 0
	circle := func(c *http.Cookie, p auth.Principal, cmd community.Command, want int) community.Result {
		t.Helper()
		sequence++
		row, err := s.circles.Get(t.Context(), "developers")
		if err != nil {
			t.Fatal(err)
		}
		cmd.Key, cmd.Version = fmt.Sprintf("docs-circle-workflow-%d", sequence), row.Version
		raw, _ := json.Marshal(cmd)
		w := serveContentAPI(h, c, "POST", "https://example.test/api/v1/community/circles/developers", string(raw), authenticatedAPIHeaders(p))
		if w.Code != want {
			t.Fatalf("circle %s: %d %s", cmd.Action, w.Code, w.Body.String())
		}
		var result community.Result
		_ = json.Unmarshal(w.Body.Bytes(), &result)
		return result
	}
	circle(readerCookie, reader, community.Command{Action: "join"}, 200)
	topic := circle(readerCookie, reader, community.Command{Action: "topic", Title: "跟着文档完成第一个项目", Body: "记录配置步骤和运行结果。", Kind: "discussion"}, 200)
	circle(ownerCookie, owner, community.Command{Action: "reply", TopicID: topic.TopicID, Body: "已经检查，配置步骤可以复现。"}, 200)
	route := fmt.Sprintf("/community/developers/topics/%d", topic.TopicID)
	body := docsHubServiceBody(t, serveContentAPI(h, readerCookie, "GET", "https://example.test"+route, "", nil), route)
	if !strings.Contains(body, "配置步骤可以复现") || !strings.Contains(body, `data-circle-command="reply"`) {
		t.Fatal("circle reply did not reach the theme")
	}
	yes := true
	circle(ownerCookie, owner, community.Command{Action: "lock", TopicID: topic.TopicID, Enabled: &yes}, 200)
	circle(readerCookie, reader, community.Command{Action: "reply", TopicID: topic.TopicID, Body: "不应允许锁定后的回复"}, 403)
	body = docsHubServiceBody(t, serveContentAPI(h, readerCookie, "GET", "https://example.test"+route, "", nil), route)
	if strings.Contains(body, `data-circle-command="reply"`) {
		t.Fatal("locked topic still offers replies")
	}
	feedbackWrite := func(c *http.Cookie, p auth.Principal, cmd feedback.Command) feedback.Result {
		t.Helper()
		sequence++
		board, err := s.feedback.Get(t.Context(), "docs")
		if err != nil {
			t.Fatal(err)
		}
		cmd.Key, cmd.Version = fmt.Sprintf("docs-feedback-workflow-%d", sequence), board.Version
		raw, _ := json.Marshal(cmd)
		w := serveContentAPI(h, c, "POST", "https://example.test/api/v1/feedback/docs", string(raw), authenticatedAPIHeaders(p))
		if w.Code != 200 {
			t.Fatalf("feedback %s: %d %s", cmd.Action, w.Code, w.Body.String())
		}
		var result feedback.Result
		_ = json.Unmarshal(w.Body.Bytes(), &result)
		return result
	}
	item := feedbackWrite(readerCookie, reader, feedback.Command{Action: "submit", Title: "补充命令执行后的预期结果", Body: "文档可以展示执行成功后的输出。", Kind: "suggestion"})
	feedbackWrite(readerCookie, reader, feedback.Command{Action: "vote", ItemID: item.ItemID, Enabled: &yes})
	feedbackWrite(ownerCookie, owner, feedback.Command{Action: "reply", ItemID: item.ItemID, Body: "已补充输出示例。"})
	feedbackWrite(ownerCookie, owner, feedback.Command{Action: "status", ItemID: item.ItemID, Status: "done"})
	route = fmt.Sprintf("/feedback/docs/items/%d", item.ItemID)
	body = docsHubServiceBody(t, serveContentAPI(h, readerCookie, "GET", "https://example.test"+route, "", nil), route)
	if !strings.Contains(body, "已补充输出示例") || !strings.Contains(body, "已完成") {
		t.Fatal("feedback completion not reflected in theme")
	}
	private := feedbackWrite(readerCookie, reader, feedback.Command{Action: "submit", Title: "DOCSHUB PRIVATE FEEDBACK", Body: "私人问题的具体描述", Kind: "issue", Private: true})
	route = fmt.Sprintf("/feedback/docs/items/%d", private.ItemID)
	if w := serveContentAPI(h, nil, "GET", "https://example.test"+route, "", nil); w.Code != 404 {
		t.Fatal("private feedback exposed", w.Code)
	}
	for _, path := range []string{"/feedback/", "/feedback/docs/", "/feedback/docs/?view=roadmap"} {
		body = docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test"+path, "", nil), path)
		if strings.Contains(body, "DOCSHUB PRIVATE FEEDBACK") {
			t.Fatal("private feedback listed", path)
		}
	}
}

func TestDocsHubWalletPurchaseAndPrivateDelivery(t *testing.T) {
	s, h, users, _, buyerCookie, buyer := newPersistentAdminTestServer(t)
	s.themes, s.config.ActiveTheme = docsHubTheme(t), "docshub"
	docsHubSeedServices(t, s, buyer.UserID)
	_, otherCookie, _ := createAndLoginTestUser(t, users, buyer, "docs-other-buyer", "docs-other@example.test", "其他读者", "subscriber")
	w := serveContentAPI(h, nil, "GET", "https://example.test/api/v1/shop/catalog", "", nil)
	var catalog struct {
		Catalog shop.Catalog `json:"catalog"`
	}
	decodeAPIResponse(t, w, &catalog)
	if strings.Contains(w.Body.String(), "DOCSHUB-PRIVATE") {
		t.Fatal("catalog leaked delivery")
	}
	body := fmt.Sprintf(`{"product":"examples","quantity":1,"version":"%d","request_id":"docs-wallet-purchase","accepted":true}`, catalog.Catalog.Version)
	w = serveContentAPI(h, buyerCookie, "POST", "https://example.test/api/v1/shop/orders", body, authenticatedAPIHeaders(buyer))
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var created struct {
		Order shop.Order `json:"order"`
	}
	decodeAPIResponse(t, w, &created)
	endpoint := "https://example.test/api/v1/shop/orders/" + created.Order.ID
	for i := 0; i < 2; i++ {
		w = serveContentAPI(h, buyerCookie, "POST", endpoint+"/pay", `{"index":0,"channel":"wallet","accepted":true}`, authenticatedAPIHeaders(buyer))
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	w = serveContentAPI(h, buyerCookie, "GET", endpoint, "", nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "DOCSHUB-PRIVATE-RESOURCE") || !strings.Contains(w.Body.String(), `"status":"completed"`) {
		t.Fatal("delivery not fulfilled", w.Code, w.Body.String())
	}
	if w = serveContentAPI(h, otherCookie, "GET", endpoint, "", nil); w.Code != 404 {
		t.Fatal("another buyer can see delivery", w.Code)
	}
	for _, route := range []string{"/shop/", "/shop/product/examples/", "/shop/orders/", "/billing/", "/account/?view=wallet"} {
		body = docsHubServiceBody(t, serveContentAPI(h, buyerCookie, "GET", "https://example.test"+route, "", nil), route)
		if strings.Contains(body, "DOCSHUB-PRIVATE-RESOURCE") {
			t.Fatal("private delivery embedded in page instead of owner-scoped API")
		}
	}
	if w = serveContentAPI(h, buyerCookie, "GET", "https://example.test/api/v1/social/billing", "", nil); w.Code != 200 {
		t.Fatal("billing unavailable", w.Code)
	}
}

func TestDocsHubFlashSubmissionPublication(t *testing.T) {
	s, h, users, repo, editorCookie, editor := newPersistentAdminTestServer(t)
	s.themes, s.config.ActiveTheme = docsHubTheme(t), "docshub"
	_, cookie, writer := createAndLoginTestUser(t, users, editor, "docs-flash-writer", "docs-flash@example.test", "快讯作者", "subscriber")
	input := flashWriteInput{ExpectedUserID: writer.UserID, Action: "save", Title: "文档示例更新", Body: "增加可运行的开发环境示例。", Comments: true}
	send := func(c *http.Cookie, actor auth.Principal, endpoint, key string) {
		t.Helper()
		payload, _ := json.Marshal(input)
		headers := authenticatedAPIHeaders(actor)
		headers["Idempotency-Key"] = key
		w := serveContentAPI(h, c, "POST", "https://example.test"+endpoint, string(payload), headers)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var result struct{ ID, Version int64 }
		decodeAPIResponse(t, w, &result)
		input.ID, input.Version = result.ID, result.Version
	}
	send(cookie, writer, "/api/v1/flash/submissions", "docs-flash-save")
	input.Action = "submit"
	send(cookie, writer, "/api/v1/flash/submissions", "docs-flash-submit")
	body := docsHubServiceBody(t, serveContentAPI(h, cookie, "GET", "https://example.test/flash/submit/", "", nil), "my flash submissions")
	if !strings.Contains(body, "文档示例更新") || !strings.Contains(body, "待审核") {
		t.Fatal("submission state missing")
	}
	input.Action, input.ExpectedUserID = "publish", editor.UserID
	send(editorCookie, editor, "/api/v1/admin/flash", "docs-flash-publish")
	post, err := repo.GetByID(t.Context(), input.ID)
	if err != nil || post.Status != content.StatusPublish {
		t.Fatal(err, post.Status)
	}
	route := content.PublicPath(post)
	body = docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test"+route, "", nil), route)
	if !strings.Contains(body, "增加可运行的开发环境示例") || !strings.Contains(body, route+"comments") {
		t.Fatal("published flash or comment endpoint missing")
	}
}
