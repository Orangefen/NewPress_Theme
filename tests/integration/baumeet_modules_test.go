package httpserver

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/html"
	"newpress.local/newpress/internal/auth"
	"newpress.local/newpress/internal/community"
	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/feedback"
	"newpress.local/newpress/internal/linkpage"
)

func bauMeetUseTheme(t *testing.T, s *Server) {
	t.Helper()
	s.themes = bauMeetFixtureTheme(t)
	s.config.ActiveTheme = "baumeet"
}

func bauMeetModuleHTML(t *testing.T, response *httptest.ResponseRecorder, module string) string {
	t.Helper()
	body := response.Body.String()
	if response.Code != 200 || !strings.Contains(body, `data-theme="baumeet"`) || !strings.Contains(body, "</html>") || strings.Contains(body, "ZgotmplZ") {
		t.Fatalf("%s public render: %d %s", module, response.Code, body)
	}
	headings := 0
	bauMeetWalk(bauMeetDocument(t, body), func(n *html.Node) {
		if n.Type == html.ElementNode && n.Data == "h1" {
			headings++
		}
	})
	if headings != 1 {
		t.Fatalf("%s has %d h1 headings", module, headings)
	}
	return body
}

func TestBauMeetCommunityFallbackAndCirclesHTTP(t *testing.T) {
	s, h, users, _, ownerCookie, owner := newPersistentAdminTestServer(t)
	bauMeetUseTheme(t, s)
	_, readerCookie, reader := createAndLoginTestUser(t, users, owner, "bau-circle-reader", "bau-circle@example.test", "圈内读者", "subscriber")
	fallback := bauMeetModuleHTML(t, bauMeetGET(h, "/community/"), "community fallback")
	if !strings.Contains(fallback, "文章与讨论") || strings.Contains(fallback, `data-module-command=`) {
		t.Fatal("disabled community fabricated circle writes")
	}
	if got := bauMeetGET(h, "/community/makers/"); got.Code != 404 {
		t.Fatal("disabled circle route exposed", got.Code)
	}
	store, err := community.NewFileStore(filepath.Join(t.TempDir(), "circles.json"))
	if err != nil {
		t.Fatal(err)
	}
	s.SetCommunityStore(store)
	s.config.CommunityEnabled = true
	empty := bauMeetModuleHTML(t, bauMeetGET(h, "/community/"), "empty circles")
	if !strings.Contains(empty, "暂无圈子") {
		t.Fatal("empty directory missing")
	}
	sequence := 0
	write := func(cookie *http.Cookie, actor auth.Principal, slug string, cmd community.Command, want int) community.Result {
		t.Helper()
		sequence++
		cmd.Key = fmt.Sprintf("baumeet-circle-%016d", sequence)
		if row, e := store.Get(t.Context(), slug); e == nil {
			cmd.Version = row.Version
		}
		raw, _ := json.Marshal(cmd)
		response := serveContentAPI(h, cookie, "POST", "https://example.test/api/v1/community/circles/"+slug, string(raw), authenticatedAPIHeaders(actor))
		if response.Code != want {
			t.Fatalf("circle %s: %d %s", cmd.Action, response.Code, response.Body.String())
		}
		var result community.Result
		_ = json.Unmarshal(response.Body.Bytes(), &result)
		return result
	}
	create := community.Command{Action: "create", Name: "公开设计圈 <script>", Description: "真实圈子介绍", Rules: "请说明问题的背景。", JoinPolicy: "open", Visibility: "public", OwnerID: owner.UserID}
	write(ownerCookie, owner, "makers", create, 200)
	create.Name, create.Visibility, create.JoinPolicy = "成员交流", "members", "approval"
	write(ownerCookie, owner, "private", create, 200)
	write(ownerCookie, owner, "closed", community.Command{Action: "create", Name: "暂停加入的圈子", Visibility: "members", JoinPolicy: "closed", OwnerID: owner.UserID}, 200)
	secret := write(ownerCookie, owner, "private", community.Command{Action: "topic", Title: "PRIVATE CIRCLE TITLE", Body: "PRIVATE CIRCLE BODY", Kind: "discussion"}, 200)
	directory := bauMeetModuleHTML(t, bauMeetGET(h, "/community/"), "circle directory")
	if !strings.Contains(directory, "&lt;script&gt;") || strings.Contains(directory, "PRIVATE CIRCLE") || strings.Contains(directory, "公开设计圈 <script>") {
		t.Fatal("directory escaping or private projection")
	}
	filtered := bauMeetModuleHTML(t, bauMeetGET(h, "/community/?q=missing"), "filtered circles")
	if !strings.Contains(filtered, "没有找到圈子") || strings.Contains(filtered, "真实圈子介绍") {
		t.Fatal("directory search ignored")
	}
	private := bauMeetModuleHTML(t, bauMeetGET(h, "/community/private/"), "private circle header")
	if !strings.Contains(private, "加入后查看话题") || strings.Contains(private, "PRIVATE CIRCLE") || strings.Contains(private, `data-module-command="topic"`) {
		t.Fatal("members-only view leaked content or composer")
	}
	if got := bauMeetGET(h, fmt.Sprintf("/community/private/topics/%d", secret.TopicID)); got.Code != 404 {
		t.Fatal("private topic leaked", got.Code)
	}
	closed := bauMeetModuleHTML(t, bauMeetGET(h, "/community/closed/"), "closed private circle")
	if !strings.Contains(closed, "暂停加入") || strings.Contains(closed, "加入后查看话题") || strings.Contains(closed, "#circle-join") {
		t.Fatal("closed circle offered an unavailable join action")
	}
	write(readerCookie, reader, "private", community.Command{Action: "join"}, 200)
	pending := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", "https://example.test/community/private/", "", nil), "pending private circle")
	if !strings.Contains(pending, "申请待审核") || !strings.Contains(pending, "撤回申请") || strings.Contains(pending, "加入后查看话题") {
		t.Fatal("pending private membership showed a join action instead of its review state")
	}
	var first community.Result
	for i := 0; i < 21; i++ {
		title := fmt.Sprintf("设计问题 %02d", i)
		first = write(ownerCookie, owner, "makers", community.Command{Action: "topic", Title: title, Body: "<script>circleXSS()</script> 正文", Kind: "question"}, 200)
	}
	directory = bauMeetModuleHTML(t, bauMeetGET(h, "/community/"), "circle directory after topics")
	if !strings.Contains(directory, "位成员") || strings.Contains(directory, "个话题") {
		t.Fatal("directory presented incomplete header projection as a topic count")
	}
	page := bauMeetModuleHTML(t, bauMeetGET(h, "/community/makers/?kind=question&sort=active"), "topic list")
	if !strings.Contains(page, "<dt>话题</dt><dd>21</dd>") {
		t.Fatal("circle detail lost its complete topic count")
	}
	links := bauMeetPostLinks(t, page, "/community/makers/topics/")
	if len(links) != 20 || strings.Contains(page, `data-module-command="topic"`) {
		t.Fatalf("anonymous topic list or page size: %d", len(links))
	}
	next := ""
	bauMeetWalk(bauMeetDocument(t, page), func(n *html.Node) {
		if n.Type == html.ElementNode && n.Data == "a" && bauMeetAttributes(n)["rel"] == "next" {
			next = bauMeetAttributes(n)["href"]
		}
	})
	parsed, _ := url.Parse(next)
	if next == "" || parsed.Query().Get("page") != "2" || parsed.Query().Get("kind") != "question" || parsed.Query().Get("sort") != "active" {
		t.Fatal("topic pagination lost filters", next)
	}
	if got := bauMeetPostLinks(t, bauMeetModuleHTML(t, bauMeetGET(h, next), "topic page two"), "/community/makers/topics/"); len(got) != 1 {
		t.Fatal("topic page two", got)
	}
	guestTopicURL := fmt.Sprintf("https://example.test/community/makers/topics/%d", first.TopicID)
	guestTopic := bauMeetModuleHTML(t, serveContentAPI(h, nil, "GET", guestTopicURL, "", nil), "public topic before joining")
	if !strings.Contains(guestTopic, "登录") || !strings.Contains(guestTopic, "加入圈子后再回复") || strings.Contains(guestTopic, "当前话题不接受回复") {
		t.Fatal("public nonmember received a topic-closed message")
	}
	write(readerCookie, reader, "makers", community.Command{Action: "join"}, 200)
	for i := 0; i < 26; i++ {
		write(readerCookie, reader, "makers", community.Command{Action: "reply", TopicID: first.TopicID, Body: fmt.Sprintf("回复 %02d <script>replyXSS()</script>", i)}, 200)
	}
	topicURL := fmt.Sprintf("https://example.test/community/makers/topics/%d", first.TopicID)
	response := serveContentAPI(h, readerCookie, "GET", topicURL, "", nil)
	topic := bauMeetModuleHTML(t, response, "circle topic")
	if response.Header().Get("Cache-Control") != "no-store" || strings.Contains(topic, "<script>circleXSS()") || strings.Contains(topic, "<script>replyXSS()") || !strings.Contains(topic, "&lt;script&gt;circleXSS()") {
		t.Fatal("topic cache/escaping")
	}
	if strings.Count(topic, `<article class="module-reply`) != 25 || !strings.Contains(topic, `data-module-command="reply"`) || !strings.Contains(topic, `disabled data-module-fields`) || !strings.Contains(topic, "<noscript>") {
		t.Fatal("reply pagination or progressive enhancement contract")
	}
	second := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", topicURL+"?page=2", "", nil), "circle reply page two")
	if strings.Count(second, `<article class="module-reply`) != 1 {
		t.Fatal("reply page two incorrect")
	}
	yes := true
	write(ownerCookie, owner, "makers", community.Command{Action: "lock", TopicID: first.TopicID, Enabled: &yes}, 200)
	locked := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", topicURL, "", nil), "locked topic")
	if strings.Contains(locked, `data-module-command="reply"`) {
		t.Fatal("locked topic rendered reply form")
	}
	write(readerCookie, reader, "makers", community.Command{Action: "reply", TopicID: first.TopicID, Body: "锁定后回复"}, 403)
	raw := `{"action":"join","key":"baumeet-no-csrf-123","version":1}`
	if r := serveContentAPI(h, readerCookie, "POST", "https://example.test/api/v1/community/circles/makers", raw, nil); r.Code != 403 {
		t.Fatal("circle write missing CSRF accepted", r.Code)
	}
	for _, query := range []string{"?q=x&q=y", "?kind=unknown", "?page=0"} {
		if r := bauMeetGET(h, "/community/makers/"+query); r.Code != 400 {
			t.Fatal("circle malformed query", query, r.Code)
		}
	}
}

func TestBauMeetLinkDirectoryHTTP(t *testing.T) {
	s, h, _, _, cookie, owner := newPersistentAdminTestServer(t)
	bauMeetUseTheme(t, s)
	empty := bauMeetModuleHTML(t, bauMeetGET(h, "/links/"), "empty links")
	if !strings.Contains(empty, "暂无链接目录") {
		t.Fatal("missing empty link directory")
	}
	cfg := linkpage.Defaults()
	sequence := 0
	write := func(cmd linkpage.Command) {
		t.Helper()
		sequence++
		cmd.Key = fmt.Sprintf("baumeet-links-%016d", sequence)
		cmd.ExpectedUserID = owner.UserID
		b, _ := s.linkPages.Get(t.Context(), "design")
		cmd.Version = b.Version
		raw, _ := json.Marshal(cmd)
		r := serveContentAPI(h, cookie, "POST", "https://example.test/api/v1/admin/link-pages/design", string(raw), authenticatedAPIHeaders(owner))
		if r.Code != 200 {
			t.Fatal(r.Code, r.Body.String())
		}
	}
	write(linkpage.Command{Action: "create", Settings: &cfg})
	write(linkpage.Command{Action: "save_item", Item: &linkpage.Item{Name: "设计工具 <script>", URL: "https://design.example.test/", Description: "工具介绍", Category: "工具", Enabled: true, Featured: true}})
	write(linkpage.Command{Action: "save_item", Item: &linkpage.Item{Name: "设计阅读", URL: "https://reading.example.test/", Category: "阅读", Enabled: true}})
	write(linkpage.Command{Action: "save_item", Item: &linkpage.Item{Name: "SECRET DISABLED LINK", URL: "https://hidden.example.test/", Enabled: false}})
	for _, style := range []string{"cards", "list", "wall"} {
		body := bauMeetModuleHTML(t, bauMeetGET(h, "/links/design/?style="+style), "links "+style)
		if !strings.Contains(body, "directory-"+style) || !strings.Contains(body, "&lt;script&gt;") || strings.Contains(body, "SECRET DISABLED LINK") || strings.Contains(body, "设计工具 <script>") {
			t.Fatal("link style/privacy/escaping", style)
		}
		found := false
		bauMeetWalk(bauMeetDocument(t, body), func(n *html.Node) {
			if n.Type == html.ElementNode && n.Data == "a" && bauMeetAttributes(n)["href"] == "https://design.example.test/" {
				a := bauMeetAttributes(n)
				found = a["target"] == "_blank" && strings.Contains(a["rel"], "noopener") && strings.Contains(a["rel"], "noreferrer")
			}
		})
		if !found {
			t.Fatal("external link protections lost")
		}
	}
	body := bauMeetModuleHTML(t, bauMeetGET(h, "/links/design/?q=design&category="+url.QueryEscape("工具")+"&style=list"), "filtered links")
	if !strings.Contains(body, "工具介绍") || strings.Contains(body, "设计阅读") {
		t.Fatal("link filtering ignored")
	}
	missing := bauMeetModuleHTML(t, bauMeetGET(h, "/links/design/?q=absent"), "empty search")
	if !strings.Contains(missing, "没有找到链接") {
		t.Fatal("link filtered empty state missing")
	}
	cfg.Search, cfg.Switcher = false, false
	write(linkpage.Command{Action: "configure", Settings: &cfg})
	disabled := bauMeetModuleHTML(t, bauMeetGET(h, "/links/design/"), "link optional controls")
	if strings.Contains(disabled, `id="links-query"`) || strings.Contains(disabled, `id="links-style"`) {
		t.Fatal("disabled controls rendered")
	}
	cfg.Enabled = false
	write(linkpage.Command{Action: "configure", Settings: &cfg})
	if r := bauMeetGET(h, "/links/design/"); r.Code != 404 {
		t.Fatal("disabled board exposed", r.Code)
	}
	admin := serveContentAPI(h, cookie, "GET", "https://example.test/admin/features/links/", "", nil)
	if admin.Code != 200 || strings.Contains(admin.Body.String(), `class="directory-page`) {
		t.Fatal("core link admin overridden", admin.Code)
	}
}

func TestBauMeetFeedbackHTTPWorkflowAndPrivacy(t *testing.T) {
	s, h, users, _, ownerCookie, owner := newPersistentAdminTestServer(t)
	bauMeetUseTheme(t, s)
	_, readerCookie, reader := createAndLoginTestUser(t, users, owner, "bau-feedback-reader", "bau-feedback@example.test", "反馈读者", "subscriber")
	empty := bauMeetModuleHTML(t, bauMeetGET(h, "/feedback/"), "empty feedback directory")
	if !strings.Contains(empty, "暂无反馈板块") {
		t.Fatal("feedback directory empty state missing")
	}
	sequence := 0
	cfg := feedback.Defaults()
	cfg.Moderation = true
	cfg.PageSize = 10
	write := func(cookie *http.Cookie, actor auth.Principal, cmd feedback.Command, want int) feedback.Result {
		t.Helper()
		sequence++
		cmd.Key = fmt.Sprintf("baumeet-feedback-%016d", sequence)
		b, _ := s.feedback.Get(t.Context(), "ideas")
		cmd.Version = b.Version
		raw, _ := json.Marshal(cmd)
		r := serveContentAPI(h, cookie, "POST", "https://example.test/api/v1/feedback/ideas", string(raw), authenticatedAPIHeaders(actor))
		if r.Code != want {
			t.Fatalf("feedback %s: %d %s", cmd.Action, r.Code, r.Body.String())
		}
		var result feedback.Result
		_ = json.Unmarshal(r.Body.Bytes(), &result)
		return result
	}
	write(ownerCookie, owner, feedback.Command{Action: "create", Settings: &cfg}, 200)
	private := write(readerCookie, reader, feedback.Command{Action: "submit", Title: "PRIVATE FEEDBACK TITLE", Body: "SECRET <script>feedbackXSS()</script>", Kind: "issue", Private: true}, 200)
	pending := write(readerCookie, reader, feedback.Command{Action: "submit", Title: "PENDING FEEDBACK TITLE", Body: "等待审核的测试反馈", Kind: "suggestion"}, 200)
	var public feedback.Result
	for i := 0; i < 11; i++ {
		public = write(ownerCookie, owner, feedback.Command{Action: "submit", Title: fmt.Sprintf("分类检索建议 %02d", i), Body: "公开正文 <script>publicFeedbackXSS()</script>", Kind: "suggestion", Category: "功能需求"}, 200)
	}
	for _, target := range []string{"/feedback/", "/feedback/ideas/", "/feedback/ideas/?view=roadmap"} {
		body := bauMeetModuleHTML(t, bauMeetGET(h, target), "feedback public")
		if strings.Contains(body, "PRIVATE FEEDBACK") || strings.Contains(body, "PENDING FEEDBACK") || strings.Contains(body, "bau-feedback@example.test") || strings.Contains(body, `data-module-command="submit"`) {
			t.Fatal("anonymous feedback privacy or write form", target)
		}
	}
	for _, id := range []int64{private.ItemID, pending.ItemID} {
		if r := bauMeetGET(h, fmt.Sprintf("/feedback/ideas/items/%d", id)); r.Code != 404 {
			t.Fatal("private/pending detail leaked", r.Code)
		}
	}
	owned := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", fmt.Sprintf("https://example.test/feedback/ideas/items/%d", private.ItemID), "", nil), "private feedback owner")
	if strings.Contains(owned, "<script>feedbackXSS()") || !strings.Contains(owned, "&lt;script&gt;feedbackXSS()") || strings.Contains(owned, `data-module-command="vote"`) {
		t.Fatal("private detail escape/voting")
	}
	listing := bauMeetModuleHTML(t, bauMeetGET(h, "/feedback/ideas/?q="+url.QueryEscape("建议")+"&category="+url.QueryEscape("功能需求")+"&kind=suggestion&sort=votes"), "filtered feedback")
	if strings.Count(listing, `data-feedback-item=`) != 10 {
		t.Fatal("feedback core page size ignored")
	}
	next := ""
	bauMeetWalk(bauMeetDocument(t, listing), func(n *html.Node) {
		a := bauMeetAttributes(n)
		if n.Type == html.ElementNode && n.Data == "a" && a["rel"] == "next" {
			next = a["href"]
		}
	})
	parsed, _ := url.Parse(next)
	if next == "" || parsed.Query().Get("page") != "2" || parsed.Query().Get("category") != "功能需求" || parsed.Query().Get("q") != "建议" || parsed.Query().Get("sort") != "votes" {
		t.Fatal("feedback pagination lost context", next)
	}
	if body := bauMeetModuleHTML(t, bauMeetGET(h, next), "feedback page two"); strings.Count(body, `data-feedback-item=`) != 1 {
		t.Fatal("feedback second page wrong")
	}
	roadmap := bauMeetModuleHTML(t, bauMeetGET(h, "/feedback/ideas/?view=roadmap"), "feedback roadmap")
	if !strings.Contains(roadmap, `class="feedback-roadmap"`) || strings.Count(roadmap, `class="feedback-column"`) != 5 {
		t.Fatal("roadmap projection ignored")
	}
	yes := true
	write(readerCookie, reader, feedback.Command{Action: "vote", ItemID: public.ItemID, Enabled: &yes}, 200)
	for i := 0; i < 31; i++ {
		write(readerCookie, reader, feedback.Command{Action: "reply", ItemID: public.ItemID, Body: fmt.Sprintf("补充意见 %02d", i)}, 200)
	}
	detailURL := fmt.Sprintf("https://example.test/feedback/ideas/items/%d", public.ItemID)
	response := serveContentAPI(h, readerCookie, "GET", detailURL, "", nil)
	detail := bauMeetModuleHTML(t, response, "feedback detail")
	if strings.Count(detail, `<article class="module-reply`) != 30 || !strings.Contains(detail, `name="enabled" value="false"`) || !strings.Contains(detail, `data-module-command="reply"`) || !strings.Contains(detail, `disabled data-module-fields`) {
		t.Fatalf("feedback reply page/vote desired state/JS guard count=%d enabled=%t reply=%t guard=%t", strings.Count(detail, `<article class="module-reply`), strings.Contains(detail, `name="enabled" value="false"`), strings.Contains(detail, `data-module-command="reply"`), strings.Contains(detail, `disabled data-module-fields`))
	}
	if strings.Contains(detail, "<script>publicFeedbackXSS()") || !strings.Contains(detail, "&lt;script&gt;publicFeedbackXSS()") || response.Header().Get("Cache-Control") != "no-store" || !strings.Contains(response.Header().Get("X-Robots-Tag"), "noindex") {
		t.Fatal("feedback HTML/security headers")
	}
	if body := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", detailURL+"?page=2", "", nil), "feedback discussion page two"); strings.Count(body, `<article class="module-reply`) != 1 {
		t.Fatal("feedback discussion page two")
	}
	missing := bauMeetModuleHTML(t, bauMeetGET(h, "/feedback/ideas/?q=absent"), "empty feedback filter")
	if !strings.Contains(missing, "没有找到反馈") {
		t.Fatal("feedback empty filter state")
	}
	cfg.Submissions, cfg.Voting, cfg.Comments, cfg.Roadmap = false, false, false, false
	write(ownerCookie, owner, feedback.Command{Action: "configure", Settings: &cfg}, 200)
	off := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", detailURL, "", nil), "feedback flags off")
	if strings.Contains(off, `data-module-command="vote"`) || strings.Contains(off, `data-module-command="reply"`) {
		t.Fatal("disabled feedback writes still rendered")
	}
	off = bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", "https://example.test/feedback/ideas/?view=roadmap", "", nil), "disabled roadmap")
	if strings.Contains(off, `data-module-command="submit"`) || strings.Contains(off, `class="feedback-roadmap"`) {
		t.Fatal("disabled submissions/roadmap rendered")
	}
	raw := `{"action":"vote","key":"baumeet-no-csrf-123","version":1,"item_id":1,"enabled":true}`
	if r := serveContentAPI(h, readerCookie, "POST", "https://example.test/api/v1/feedback/ideas", raw, nil); r.Code != 403 {
		t.Fatal("feedback CSRF bypass", r.Code)
	}
	for _, query := range []string{"?q=a&q=b", "?kind=unknown", "?page=0"} {
		if r := bauMeetGET(h, "/feedback/ideas/"+query); r.Code != 400 {
			t.Fatal("feedback malformed query", query, r.Code)
		}
	}
	cfg.Enabled = false
	write(ownerCookie, owner, feedback.Command{Action: "configure", Settings: &cfg}, 200)
	if r := bauMeetGET(h, "/feedback/ideas/"); r.Code != 404 {
		t.Fatal("disabled feedback board exposed", r.Code)
	}
}

func bauMeetSeedModules(t *testing.T, s *Server, owner auth.Principal) {
	t.Helper()
	now := time.Now().UTC()
	actor := community.Actor{ID: owner.UserID, Admin: true}
	store, err := community.NewFileStore(filepath.Join(t.TempDir(), "circles.json"))
	if err != nil {
		t.Fatal(err)
	}
	s.SetCommunityStore(store)
	s.config.CommunityEnabled = true
	sequence := 0
	circle := func(slug string, cmd community.Command) community.Result {
		t.Helper()
		sequence++
		cmd.Key = fmt.Sprintf("baumeet-ui-circle-%016d", sequence)
		b, _ := store.Get(t.Context(), slug)
		cmd.Version = b.Version
		r, e := store.Apply(t.Context(), slug, actor, cmd, now)
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	for _, row := range []struct{ slug, name, description, visibility string }{{"makers", "设计与实践", "记录设计过程，讨论材料、排版与日常物件。", "public"}, {"reading", "阅读小组", "成员共同整理的阅读记录。", "members"}} {
		circle(row.slug, community.Command{Action: "create", Name: row.name, Description: row.description, Rules: "尊重他人，注明引用来源。", JoinPolicy: "open", Visibility: row.visibility, OwnerID: owner.UserID})
	}
	for i, title := range []string{"如何在长文章中安排图文节奏？", "分享一次旧物修复的过程", "你最近读了哪本设计书？"} {
		r := circle("makers", community.Command{Action: "topic", Title: title, Body: "这里收集具体的使用经验与实践记录。欢迎补充你的做法。", Kind: []string{"question", "discussion", "discussion"}[i]})
		circle("makers", community.Command{Action: "reply", TopicID: r.TopicID, Body: "先把主要内容分组，再根据阅读顺序调整间距，通常会更容易判断。"})
	}
	sequence = 0
	fcfg := feedback.Defaults()
	fcfg.Description = "查看站点建议、问题与处理进度。"
	fa := feedback.Actor{ID: owner.UserID, Admin: true}
	fb := func(cmd feedback.Command) feedback.Result {
		t.Helper()
		sequence++
		cmd.Key = fmt.Sprintf("baumeet-ui-feedback-%016d", sequence)
		b, _ := s.feedback.Get(t.Context(), "ideas")
		cmd.Version = b.Version
		r, e := s.feedback.Apply(t.Context(), "ideas", fa, cmd, now)
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	fb(feedback.Command{Action: "create", Settings: &fcfg})
	for i, row := range []struct{ title, body, status string }{{"希望增加按作者订阅", "阅读同一位作者的文章时，希望能快速订阅后续更新。", "planned"}, {"手机目录可否显示当前章节", "阅读长文章时，希望在目录中更容易找到当前位置。", "progress"}, {"分类筛选可以保留搜索词", "切换分类时保留已经输入的关键词，便于继续查找。", "done"}, {"链接目录增加图标墙", "在链接较多时，希望可以使用更紧凑的图标视图。", "new"}} {
		r := fb(feedback.Command{Action: "submit", Title: row.title, Body: row.body, Kind: "suggestion", Category: "功能需求"})
		if row.status != "new" {
			fb(feedback.Command{Action: "status", ItemID: r.ItemID, Status: row.status, Body: "已记录处理进度。"})
		}
		if i == 0 {
			fb(feedback.Command{Action: "reply", ItemID: r.ItemID, Body: "已列入后续计划，具体安排会在此更新。", Official: true})
		}
	}
	lcfg := linkpage.Defaults()
	lcfg.Name = "设计书签"
	lcfg.Description = "常用的设计资料与工具。"
	la := linkpage.Actor{ID: owner.UserID, Admin: true}
	sequence = 0
	link := func(cmd linkpage.Command) {
		t.Helper()
		sequence++
		cmd.Key = fmt.Sprintf("baumeet-ui-link-%016d", sequence)
		b, _ := s.linkPages.Get(t.Context(), "design")
		cmd.Version = b.Version
		cmd.ExpectedUserID = owner.UserID
		if _, e := s.linkPages.Apply(t.Context(), "design", la, cmd, now); e != nil {
			t.Fatal(e)
		}
	}
	link(linkpage.Command{Action: "create", Settings: &lcfg})
	for _, row := range []struct{ name, host, category, description string }{{"Bauhaus Archiv", "https://www.bauhaus.de/", "资料", "包豪斯档案与展览。"}, {"Google Fonts", "https://fonts.google.com/", "工具", "开源字体目录。"}, {"MDN Web Docs", "https://developer.mozilla.org/", "资料", "Web 标准与开发文档。"}, {"Figma", "https://www.figma.com/", "工具", "界面设计与协作。"}} {
		link(linkpage.Command{Action: "save_item", Item: &linkpage.Item{Name: row.name, URL: row.host, Category: row.category, Description: row.description, Enabled: true}})
	}
}

func TestBauMeetCurrentSettingsImport(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	current := m.SettingsSnapshot()
	for _, key := range []string{"animate", "show_hero", "use_site_icon"} {
		current.Values[key] = false
	}
	document := map[string]any{"schema": 1, "theme": current.Theme, "theme_version": current.ThemeVersion, "values": current.Values}
	raw, _ := json.Marshal(document)
	saved, fields, err := m.ImportSettingsRevision(bytes.NewReader(raw), m.SettingsSnapshot().Revision)
	if err != nil || len(fields) != 0 {
		t.Fatal("current settings rejected", fields, err)
	}
	for _, key := range []string{"animate", "show_hero", "use_site_icon"} {
		if saved.Values[key] != false {
			t.Fatal("current preference changed", key, saved.Values[key])
		}
	}
	if saved.Values["home_feed_visibility"] != "both" || saved.Values["home_stats_visibility"] != "hidden" {
		t.Fatal("current module settings changed", saved.Values)
	}
	for _, key := range []string{"home_custom_title", "home_custom_html", "home_custom_surface", "home_custom_visibility"} {
		before := m.SettingsSnapshot()
		if _, exists := before.Values[key]; exists {
			t.Fatal("retired setting remains", key)
		}
		before.Values[key] = "retired"
		document["values"] = before.Values
		raw, _ = json.Marshal(document)
		if _, fields, err := m.ImportSettingsRevision(bytes.NewReader(raw), before.Revision); err == nil && fields[key] == "" {
			t.Fatal("retired setting accepted", key)
		}
		if m.SettingsSnapshot().Revision != before.Revision {
			t.Fatal("rejected import changed settings", key)
		}
	}
	if err := m.Load(); err != nil {
		t.Fatal(err)
	}
	if m.SettingsSnapshot().Values["animate"] != false {
		t.Fatal("current import did not survive reload")
	}
}

func TestBauMeetHomeLayoutHTTPAndBusinessGates(t *testing.T) {
	s, h, _, repository, _, owner := newPersistentAdminTestServer(t)
	bauMeetUseTheme(t, s)
	bauMeetSeedModules(t, s, owner)
	category, err := repository.CreateTerm(t.Context(), content.TermInput{Taxonomy: content.TaxonomyCategory, Name: "设计资料", Slug: "design-notes"})
	if err != nil {
		t.Fatal(err)
	}
	tag, err := repository.CreateTerm(t.Context(), content.TermInput{Taxonomy: content.TaxonomyTag, Name: "排版", Slug: "type"})
	if err != nil {
		t.Fatal(err)
	}
	var postIDs []int64
	for i := 0; i < 4; i++ {
		p, e := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Title: fmt.Sprintf("布局测试文章 %d", i), Slug: fmt.Sprintf("layout-post-%d", i), AuthorID: owner.UserID, AuthorName: owner.Label(), CategoryIDs: []int64{category.ID}, TagNames: []string{tag.Name}, PublishedAt: time.Now().Add(-time.Hour)})
		if e != nil {
			t.Fatal(e)
		}
		postIDs = append(postIDs, p.ID)
	}
	if _, err := repository.SaveSeries(t.Context(), 0, content.Mutation{}, content.SeriesInput{Kind: content.SeriesKindSequence, Status: content.StatusPublish, Slug: "layout-series", Title: "布局测试系列", PostIDs: postIDs}); err != nil {
		t.Fatal(err)
	}
	values := s.themes.SettingsSnapshot().Values
	for key := range values {
		if strings.HasPrefix(key, "home_") && strings.HasSuffix(key, "_visibility") {
			values[key] = "hidden"
		}
	}
	values["home_custom_blocks"] = `[{"key":"custom_one","title":"测试内容甲","html":"<p><strong>safe custom one</strong></p><script>alert('baumeet-unsafe-script')</script>","surface":true,"visibility":"desktop"},{"key":"custom_two","title":"测试内容乙","html":"<p onclick=\"alert('baumeet-unsafe-click')\">safe custom two</p><a href=\"javascript:alert('baumeet-unsafe-url')\">unsafe link</a>","surface":false,"visibility":"mobile"}]`
	values["home_top_order"], values["home_main_order"], values["home_aside_order"] = "custom_one,notice", "feed", "custom_two,stats"
	values["home_notice_visibility"], values["home_feed_visibility"], values["home_stats_visibility"] = "both", "both", "desktop"
	values["home_notice_text"], values["home_notice_title"], values["sidebar_enabled"] = "来自核心设置的公告", "站点公告", true
	save := func() {
		t.Helper()
		if _, fields, err := s.themes.SaveSettingsRevision(s.themes.SettingsSnapshot().Revision, values); err != nil || len(fields) > 0 {
			t.Fatal("home settings", fields, err)
		}
	}
	save()
	body := bauMeetModuleHTML(t, bauMeetGET(h, "/"), "home layout")
	previous := -1
	for _, block := range []string{"custom_one", "notice", "feed", "custom_two", "stats"} {
		at := strings.Index(body, `data-home-block="`+block+`"`)
		if at <= previous {
			t.Fatalf("home region order dropped %s", block)
		}
		previous = at
	}
	for _, unsafe := range []string{"baumeet-unsafe-script", "onclick=", "javascript:"} {
		if strings.Contains(body, unsafe) {
			t.Fatal("custom HTML policy bypass", unsafe)
		}
	}
	if !strings.Contains(body, "<strong>safe custom one</strong>") || !strings.Contains(body, "safe custom two") {
		t.Fatal("custom HTML lost safe markup/content")
	}
	for _, fragment := range []string{"home-visible-desktop", "home-visible-mobile", "home-module-surface", `data-home-region="top"`, `data-home-region="main"`, `data-home-region="aside"`, "home-has-aside", "来自核心设置的公告"} {
		if !strings.Contains(body, fragment) {
			t.Fatal("home visibility/surface/region contract", fragment)
		}
	}
	values["home_stats_visibility"] = "hidden"
	save()
	mobileOnly := bauMeetModuleHTML(t, bauMeetGET(h, "/"), "mobile-only aside")
	if strings.Contains(mobileOnly, "home-has-aside") || !strings.Contains(mobileOnly, `data-home-region="aside"`) {
		t.Fatal("mobile-only sidebar reserved a desktop column")
	}
	values["sidebar_enabled"] = false
	save()
	withoutAside := bauMeetModuleHTML(t, bauMeetGET(h, "/"), "sidebar disabled")
	if strings.Contains(withoutAside, `data-home-region="aside"`) {
		t.Fatal("sidebar feature toggle ignored")
	}
	for key := range values {
		if strings.HasPrefix(key, "home_") && strings.HasSuffix(key, "_visibility") {
			values[key] = "both"
		}
	}
	values["sidebar_enabled"], values["home_slide_1_image"], values["home_slide_1_title"], values["home_slide_1_url"] = true, "/fixture/cover.svg", "可读的轮播图", "/explore/"
	save()
	settings := s.siteSettings.Snapshot()
	settings.Settings.API.PublicPostsEnabled = true
	if _, fields, err := s.siteSettings.Save(settings.Revision, settings.Settings); err != nil || len(fields) > 0 {
		t.Fatal(fields, err)
	}
	all := bauMeetModuleHTML(t, bauMeetGET(h, "/"), "available home catalog")
	for _, block := range []string{"hero", "notice", "channels", "categories", "carousel", "search_banner", "feed", "series", "spotlight", "community", "welcome", "recent", "authors", "tags", "stats", "subscribe"} {
		if !strings.Contains(all, `data-home-block="`+block+`"`) {
			t.Error("available core home block not rendered", block)
		}
	}
	// Unconfigured business services must not be advertised by the theme.
	if strings.Contains(all, `data-home-block="checkin"`) {
		t.Fatal("unconfigured check-in service advertised")
	}
	settings = s.siteSettings.Snapshot()
	settings.Settings.API.PublicPostsEnabled = false
	if settings.Settings.Modules == nil {
		settings.Settings.Modules = map[string]bool{}
	}
	settings.Settings.Modules["community"], settings.Settings.Modules["series"] = false, false
	if _, fields, err := s.siteSettings.Save(settings.Revision, settings.Settings); err != nil || len(fields) > 0 {
		t.Fatal(fields, err)
	}
	gated := bauMeetModuleHTML(t, bauMeetGET(h, "/"), "home module business gates")
	for _, block := range []string{"community", "series", "subscribe", "checkin"} {
		if strings.Contains(gated, `data-home-block="`+block+`"`) {
			t.Error("disabled core service rendered", block)
		}
	}
}

func TestBauMeetFeedbackVerificationHTTP(t *testing.T) {
	s, h, users, _, ownerCookie, owner := newPersistentAdminTestServer(t)
	bauMeetUseTheme(t, s)
	_, readerCookie, reader := createAndLoginTestUser(t, users, owner, "bau-verify-reader", "bau-verify@example.test", "验证读者", "subscriber")
	cfg := feedback.Defaults()
	raw, _ := json.Marshal(feedback.Command{Action: "create", Key: "baumeet-verify-create-123", Settings: &cfg})
	created := serveContentAPI(h, ownerCookie, "POST", "https://example.test/api/v1/feedback/ideas", string(raw), authenticatedAPIHeaders(owner))
	if created.Code != 200 {
		t.Fatal(created.Code, created.Body.String())
	}
	var result feedback.Result
	_ = json.Unmarshal(created.Body.Bytes(), &result)
	enableTestVerification(t, s)
	page := bauMeetModuleHTML(t, serveContentAPI(h, readerCookie, "GET", "https://example.test/feedback/ideas/", "", nil), "feedback verification")
	if !strings.Contains(page, `data-verification-required="true"`) || !strings.Contains(page, "/js/verification.js") || strings.Contains(page, "fixture-private-secret") {
		t.Fatal("feedback verification projection missing/private")
	}
	command := map[string]any{"action": "submit", "key": "baumeet-verify-submit-123", "version": result.Version, "title": "启用验证后的反馈", "body": "验证通过才允许提交这条反馈。", "kind": "suggestion"}
	raw, _ = json.Marshal(command)
	denied := serveContentAPI(h, readerCookie, "POST", "https://example.test/api/v1/feedback/ideas", string(raw), authenticatedAPIHeaders(reader))
	if denied.Code != 422 {
		t.Fatal("feedback verification bypass", denied.Code, denied.Body.String())
	}
	command["verification_token"] = mintHTTPVerification(t, h, "feedback", "baumeet")
	raw, _ = json.Marshal(command)
	accepted := serveContentAPI(h, readerCookie, "POST", "https://example.test/api/v1/feedback/ideas", string(raw), authenticatedAPIHeaders(reader))
	if accepted.Code != 200 {
		t.Fatal("verified feedback failed", accepted.Code, accepted.Body.String())
	}
}
