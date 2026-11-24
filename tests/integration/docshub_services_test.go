package httpserver

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"newpress.local/newpress/internal/announcement"
	"newpress.local/newpress/internal/auth"
	"newpress.local/newpress/internal/community"
	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/feedback"
	"newpress.local/newpress/internal/linkpage"
	"newpress.local/newpress/internal/questions"
	"newpress.local/newpress/internal/recognition"
	"newpress.local/newpress/internal/shop"
	"newpress.local/newpress/internal/virtualcurrency"
)

// Seed real core services for both route coverage and the opt-in browser fixture.
func docsHubSeedServices(t *testing.T, s *Server, owner int64) {
	t.Helper()
	if owner <= 0 {
		owner = 1
	}
	now := time.Now()
	q, err := questions.NewFileStore("")
	if err != nil {
		t.Fatal(err)
	}
	s.SetQuestionsStore(q)
	question, err := q.Apply(t.Context(), 0, questions.Actor{ID: owner}, questions.Command{Action: "create", Key: "docs-question-fixture", Title: "如何配置开发环境中的路径别名？", Body: "按照安装文档完成后，导入组件时提示找不到模块。\n\n## 已经尝试\n重新安装依赖并重启开发服务。", Tags: []string{"开发环境", "入门"}}, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = q.Apply(t.Context(), question.ID, questions.Actor{ID: owner + 1}, questions.Command{Action: "answer", Key: "docs-answer-fixture", Version: question.Version, Body: "检查配置中的 **路径映射**，并确认编辑器读取了同一份配置。"}, now); err != nil {
		t.Fatal(err)
	}
	circles, err := community.NewFileStore(filepath.Join(t.TempDir(), "circles.json"))
	if err != nil {
		t.Fatal(err)
	}
	s.SetCommunityStore(circles)
	s.config.CommunityEnabled = true
	circle, err := circles.Apply(t.Context(), "developers", community.Actor{ID: owner, Admin: true}, community.Command{Action: "create", Key: "docs-circle-fixture", Name: "开发者学习小组", Description: "交流文档实践与项目经验。", Visibility: "public", JoinPolicy: "open", OwnerID: owner}, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = circles.Apply(t.Context(), "developers", community.Actor{ID: owner}, community.Command{Action: "topic", Key: "docs-topic-fixture", Version: circle.Version, Title: "分享你的第一个项目", Body: "欢迎记录学习过程和遇到的问题。", Kind: "discussion"}, now); err != nil {
		t.Fatal(err)
	}
	cfg := feedback.Defaults()
	cfg.Name = "文档改进"
	cfg.Description = "报告文档问题，跟进改进进度。"
	cfg.Moderation = false
	board, err := s.feedback.Apply(t.Context(), "docs", feedback.Actor{ID: owner, Admin: true}, feedback.Command{Action: "create", Key: "docs-feedback-fixture", Settings: &cfg}, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.feedback.Apply(t.Context(), "docs", feedback.Actor{ID: owner, Admin: true}, feedback.Command{Action: "submit", Key: "docs-feedback-item", Version: board.Version, Title: "补充本地开发环境说明", Body: "希望为安装章节增加常见错误与排查步骤。", Kind: "suggestion"}, now); err != nil {
		t.Fatal(err)
	}
	links := linkpage.Defaults()
	links.Name = "开发者资源"
	links.Description = "开发工具与参考资料。"
	directory, err := s.linkPages.Apply(t.Context(), "developers", linkpage.Actor{ID: owner, Admin: true}, linkpage.Command{Action: "create", Key: "docs-links-fixture", ExpectedUserID: owner, Settings: &links}, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.linkPages.Apply(t.Context(), "developers", linkpage.Actor{ID: owner, Admin: true}, linkpage.Command{Action: "save_item", Key: "docs-link-fixture", ExpectedUserID: owner, Version: directory.Version, Item: &linkpage.Item{Name: "技术参考资料", URL: "https://example.org/docs", Description: "参考资料与接口说明", Category: "参考", Enabled: true}}, now); err != nil {
		t.Fatal(err)
	}
	if _, err = s.repository.Create(t.Context(), content.PostInput{Type: content.TypeFlash, Status: content.StatusPublish, Slug: "docs-update", Title: "开发指南更新", AuthorID: owner, AuthorName: "文档团队", ContentSource: "<p>新增开发环境排查与组件实践示例。</p>", CommentStatus: content.CommentOpen, Flash: &content.FlashFields{SourceName: "文档团队", SourceURL: "https://example.org/docs", Important: true}}); err != nil {
		t.Fatal(err)
	}
	_, _, coin := commerceHTTPStore(t, s)
	coinSettings, err := coin.Settings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	coinSettings.RequireVerifiedEmail = false
	coinSettings, err = coin.UpdateSettings(t.Context(), coinSettings.Version, coinSettings)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = coin.Adjust(t.Context(), virtualcurrency.Adjustment{ActorID: owner, UserID: owner, Delta: 10000, ExpectedVersion: coinSettings.Version, RequestID: "docs-learning-fund", Reason: "隔离演示学习积分"}); err != nil {
		t.Fatal(err)
	}
	identityBackend, err := recognition.NewFileBackend("")
	if err != nil {
		t.Fatal(err)
	}
	s.SetRecognitionService(&recognition.Service{Backend: identityBackend, Users: s.auth, Content: s.repository, Currencies: s.currencyCatalog})
	backend, err := shop.NewFileBackend("")
	if err != nil {
		t.Fatal(err)
	}
	service := &shop.Service{Backend: backend, Currencies: s.currencyCatalog, Users: s.auth}
	catalog := shop.InitialState().Catalog
	catalog.Enabled = true
	catalog.Products = []shop.Product{{Key: "handbook", Title: "开发实践手册", Kind: "cdk", Mode: "direct", Enabled: true, Currency: "CNY", Price: 1200, Stock: 2, Codes: []string{"DOCSHUB-PRIVATE-CODE-1", "DOCSHUB-PRIVATE-CODE-2"}}}
	catalog.Products = append(catalog.Products, shop.Product{Key: "examples", Title: "项目实践示例", Kind: "virtual", Mode: "direct", Enabled: true, Currency: "wallet:main", Precision: 2, Price: 100, Stock: 10, Delivery: "DOCSHUB-PRIVATE-RESOURCE"})
	if _, err = service.SaveCatalog(t.Context(), catalog); err != nil {
		t.Fatal(err)
	}
	s.SetShopService(service)
	state, err := s.announcements.Snapshot(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range []announcement.Item{{Title: "学习指南更新公告", Body: "## 新增内容\n增加开发环境排查步骤。", Date: now.Add(-time.Hour), Published: true, Pinned: true}, {Title: "DOCSHUB PRIVATE ANNOUNCEMENT", Date: now}} {
		state, err = s.announcements.Save(t.Context(), state.Revision, "save", item)
		if err != nil {
			t.Fatal(err)
		}
	}
}

func docsHubServiceBody(t *testing.T, w *httptest.ResponseRecorder, route string) string {
	t.Helper()
	body := w.Body.String()
	if w.Code != 200 || !strings.Contains(body, `data-theme="docshub"`) || !strings.Contains(body, "</html>") || strings.Contains(body, "ZgotmplZ") {
		t.Fatalf("%s: %d %.1800s", route, w.Code, body)
	}
	if strings.Contains(body, "DOCSHUB-PRIVATE-CODE") {
		t.Fatal("private delivery leaked")
	}
	return body
}

func TestDocsHubServiceRoutesAndAssets(t *testing.T) {
	s, h, _, _, cookie, owner := newPersistentAdminTestServer(t)
	s.themes = docsHubTheme(t)
	s.config.ActiveTheme = "docshub"
	docsHubSeedServices(t, s, owner.UserID)
	// Every public default-theme entry must have an explicit DocsHub implementation.
	var baseline, manifest struct{ Templates map[string]string }
	raw, err := os.ReadFile(filepath.Join("..", "..", "themes", "chunnel", "theme.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &baseline); err != nil {
		t.Fatal(err)
	}
	raw, err = os.ReadFile(filepath.Join(os.Getenv("NEWPRESS_DOCSHUB_SOURCE"), "theme.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	for page := range baseline.Templates {
		if manifest.Templates[page] == "" {
			t.Errorf("missing template: %s", page)
		}
	}
	assets := map[string]bool{}
	routes := []string{"/account/", "/account/access/", "/account/access/?flow=recover", "/account/?view=profile", "/account/?view=notifications", "/account/?view=wallet", "/account/?view=progression", "/account/?view=identity", "/billing/", "/shop/", "/shop/orders/", "/shop/product/handbook/", "/questions/", "/questions/?status=open", "/questions/1/", "/questions/new/", "/community/", "/community/developers/", "/community/developers/topics/1", "/feedback/", "/feedback/docs/", "/feedback/docs/?view=roadmap", "/feedback/docs/items/1", "/links/", "/links/developers/", "/links/developers/?style=list", "/flash/", "/flash/docs-update/", "/flash/submit/", "/tools/", "/tools/device-mockup/"}
	routes = append(routes, "/announcements/", "/announcements/1/", "/announcements/?scope=pinned", "/announcements/?q=missing")
	for _, signedIn := range []bool{false, true} {
		for _, route := range routes {
			t.Run(fmt.Sprintf("%t%s", signedIn, route), func(t *testing.T) {
				var c *http.Cookie
				if signedIn {
					c = cookie
				}
				w := serveContentAPI(h, c, "GET", "https://example.test"+route, "", nil)
				body := docsHubServiceBody(t, w, route)
				if strings.Contains(body, "DOCSHUB PRIVATE ANNOUNCEMENT") {
					t.Fatal("unpublished announcement leaked")
				}
				if route == "/announcements/1/" && !strings.Contains(body, "增加开发环境排查步骤") {
					t.Fatal("announcement body missing")
				}
				for _, match := range regexp.MustCompile(`(?:src|href)="((?:/core-assets/|/theme-assets/)[^"?]+)`).FindAllStringSubmatch(body, -1) {
					assets[match[1]] = true
				}
				if route == "/questions/1/" && !strings.Contains(body, "<strong>路径映射</strong>") {
					t.Fatal("answer HTML lost")
				}
				if route == "/flash/docs-update/" && strings.Contains(body, `action="/posts/`) {
					t.Fatal("flash comment posts to article endpoint")
				}
			})
		}
	}
	for asset := range assets {
		w := serveContentAPI(h, nil, "GET", "https://example.test"+asset, "", nil)
		if w.Code != 200 {
			t.Errorf("asset %s: %d", asset, w.Code)
		}
	}
}

func TestDocsHubQuestionWorkflow(t *testing.T) {
	s, h, users, _, ownerCookie, owner := newPersistentAdminTestServer(t)
	s.themes = docsHubTheme(t)
	s.config.ActiveTheme = "docshub"
	docsHubSeedServices(t, s, owner.UserID)
	_, readerCookie, reader := createAndLoginTestUser(t, users, owner, "docs-reader", "docs-reader@example.test", "文档读者", "subscriber")
	post := func(cookie *http.Cookie, p auth.Principal, path, raw string) *httptest.ResponseRecorder {
		return serveContentAPI(h, cookie, "POST", "https://example.test"+path, raw, authenticatedAPIHeaders(p))
	}
	w := post(readerCookie, reader, "/api/v1/questions/", `{"action":"create","key":"docs-question-cycle","title":"如何验证文档中的配置步骤？","body":"按照配置步骤执行后，怎样检查结果？","tags":["配置"]}`)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var created questions.Result
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	detail := fmt.Sprintf("/questions/%d/", created.ID)
	body := docsHubServiceBody(t, serveContentAPI(h, readerCookie, "GET", "https://example.test"+detail, "", nil), detail)
	if !strings.Contains(body, `data-qa-command="edit"`) {
		t.Fatal("author cannot edit own question")
	}
	w = post(ownerCookie, owner, fmt.Sprintf("/api/v1/questions/%d/", created.ID), fmt.Sprintf(`{"action":"answer","key":"docs-answer-cycle","version":%d,"body":"可以检查服务状态并运行示例请求。"}`, created.Version))
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var answered struct {
		Version int64  `json:"version"`
		URL     string `json:"url"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &answered); err != nil {
		t.Fatal(err)
	}
	answerURL, err := url.Parse(answered.URL)
	if err != nil {
		t.Fatal(err)
	}
	answerID, err := strconv.ParseInt(strings.TrimPrefix(answerURL.Fragment, "answer-"), 10, 64)
	if err != nil || answerID <= 0 {
		t.Fatalf("answer response must link to the new answer: %s", w.Body.String())
	}
	w = post(readerCookie, reader, fmt.Sprintf("/api/v1/questions/%d/", created.ID), fmt.Sprintf(`{"action":"accept","key":"docs-accept-cycle","version":%d,"answer_id":%d}`, answered.Version, answerID))
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	body = docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test"+detail, "", nil), detail)
	if !strings.Contains(body, "已解决") || !strings.Contains(body, "已采纳") {
		t.Fatal("accepted answer not reflected in document UI")
	}
	if w = serveContentAPI(h, readerCookie, "POST", "https://example.test/api/v1/questions/", `{"action":"create","key":"docs-forged-csrf","title":"forged","body":"forged"}`, nil); w.Code != 403 {
		t.Fatal("CSRF not enforced", w.Code)
	}
}

func TestDocsHubPublicQuestionProjectionPrivacy(t *testing.T) {
	v := questionsView{Question: questionView{Question: questions.Question{Body: "PRIVATE SOURCE", Reports: []questions.Report{{Reason: "PRIVATE REPORT"}}}, AnswersView: []questionAnswerView{{Answer: questions.Answer{ID: 1, Hidden: true, Body: "HIDDEN ANSWER"}}, {Answer: questions.Answer{ID: 2, Body: "UNAUTHORIZED EDIT SOURCE"}}}}}
	p := publicQuestions(v)
	b, _ := json.Marshal(p)
	for _, secret := range []string{"PRIVATE SOURCE", "PRIVATE REPORT", "HIDDEN ANSWER", "UNAUTHORIZED EDIT SOURCE"} {
		if strings.Contains(string(b), secret) {
			t.Fatalf("projection leaked %s", secret)
		}
	}
	if len(p.Question.AnswersView) != 1 || p.Question.AnswersView[0].ID != 2 {
		t.Fatal("visible answer projection missing")
	}
}
