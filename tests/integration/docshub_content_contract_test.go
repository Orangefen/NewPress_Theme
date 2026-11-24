package httpserver

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/notification"
	"newpress.local/newpress/internal/resources"
)

func TestDocsHubArticleComponentsAndProtectedResources(t *testing.T) {
	s, h, _, repo, cookie, owner := newPersistentAdminTestServer(t)
	s.themes, s.config.ActiveTheme = docsHubTheme(t), "docshub"
	docsHubSeedServices(t, s, owner.UserID)
	c := testComponent("video")
	c.Provider, c.UID = "youtube", "dQw4w9WgXcQ"
	cfg := resourceFixtureConfig()
	p := createWidgetPost(t, repo, content.PostInput{AuthorID: owner.UserID, Title: "文档视频与学习资料", Slug: "docs-resources", Status: content.StatusPublish, ContentSource: "<h2>实践步骤</h2>" + componentSource(c), Resources: &cfg})
	w := serveContentAPI(h, nil, "GET", "https://example.test/posts/"+p.Slug, "", nil)
	body := docsHubServiceBody(t, w, "article resources")
	if !strings.Contains(body, "newpress-components.js") || !strings.Contains(body, "newpress-resources.js") || !strings.Contains(w.Header().Get("Content-Security-Policy"), "https://www.youtube-nocookie.com") {
		t.Fatal("core resource/component assets or frame policy missing")
	}
	for _, secret := range []string{"SECRET_BODY", "SECRET_LINK", "SECRET_CODE", "SECRET_PASSWORD"} {
		if strings.Contains(body, secret) {
			t.Fatal("protected resource leaked", secret)
		}
	}
	item := resources.FromMeta(p.Meta).Items[0]
	endpoint := fmt.Sprintf("https://example.test/api/v1/article-resources/%d/bundle", p.ID)
	input := resourceActionInput{Action: "points", Variant: "complete", Condition: "points", Group: 1, Revision: resources.Hash(item), Accepted: true}
	for range 2 {
		w = serveContentAPI(h, cookie, "POST", endpoint, currencyJSON(t, input), authenticatedAPIHeaders(owner))
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	w = serveContentAPI(h, cookie, "GET", endpoint, "", nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "SECRET_BODY") {
		t.Fatal("unlocked resource missing")
	}
	w = serveContentAPI(h, nil, "GET", endpoint, "", nil)
	if strings.Contains(w.Body.String(), "SECRET_BODY") {
		t.Fatal("unlocked resource exposed to guest")
	}
}

func TestDocsHubUnsubscribeConfirmationAndCompletion(t *testing.T) {
	s, h, _, _, _, owner := newPersistentAdminTestServer(t)
	s.themes, s.config.ActiveTheme = docsHubTheme(t), "docshub"
	p, err := s.notifications.Store.Preferences(t.Context(), owner.UserID)
	if err != nil {
		t.Fatal(err)
	}
	p.Email, p.Weekly = true, true
	p, err = s.notifications.Store.SavePreferences(t.Context(), p, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	token := notification.UnsubscribeToken(p)
	route := fmt.Sprintf("https://example.test/account/notifications/unsubscribe/?u=%d&t=%s", p.UserID, token)
	w := serveContentAPI(h, nil, "GET", route, "", nil)
	docsHubServiceBody(t, w, route)
	if !strings.Contains(w.Body.String(), "确认退订邮件") {
		t.Fatal("confirmation missing")
	}
	if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatal("unsubscribe token cache/referrer exposure")
	}
	form := url.Values{"u": {fmt.Sprint(p.UserID)}, "t": {token}}
	w = serveContentAPI(h, nil, "POST", "https://example.test/account/notifications/unsubscribe/", form.Encode(), map[string]string{"Content-Type": "application/x-www-form-urlencoded", "Origin": "null"})
	body := docsHubServiceBody(t, w, "unsubscribe completion")
	if !strings.Contains(body, "已关闭") {
		t.Fatal("unsubscribe completion state missing")
	}
	current, err := s.notifications.Store.Preferences(t.Context(), owner.UserID)
	if err != nil || current.Email || current.Weekly {
		t.Fatal("unsubscribe not persisted", err)
	}
}
