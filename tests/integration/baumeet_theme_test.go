package httpserver

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/html"

	"newpress.local/newpress/internal/auth"
	"newpress.local/newpress/internal/comment"
	"newpress.local/newpress/internal/config"
	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/extension"
	"newpress.local/newpress/internal/plugin"
	"newpress.local/newpress/internal/presentation"
	"newpress.local/newpress/internal/site"
	"newpress.local/newpress/internal/theme"
	"newpress.local/newpress/internal/verification"
	"newpress.local/newpress/internal/virtualcurrency"
)

func bauMeetFixtureTheme(t *testing.T) *theme.Manager {
	t.Helper()
	source := os.Getenv("NEWPRESS_BAUMEET_SOURCE")
	if source == "" {
		t.Fatal("set NEWPRESS_BAUMEET_SOURCE via scripts/check_core.py --theme baumeet")
	}
	root := t.TempDir()
	if err := extension.CopyTree(t.Context(), source, filepath.Join(root, "baumeet")); err != nil {
		t.Fatal(err)
	}
	m := theme.NewManager(root, "baumeet", theme.WithSettingsDir(t.TempDir()))
	if err := m.Load(); err != nil {
		t.Fatal(err)
	}
	return m
}

// Every fixture owns temporary settings and plugins and an in-memory content
// repository. Neither this helper nor the browser preview opens production var.
func bauMeetFixtureContent(t *testing.T) *content.MemoryRepository {
	t.Helper()
	repository := content.NewMemoryRepository(false)
	rows := []struct{ slug, title, excerpt, category string }{
		{"form-follows-feeling", "形式之外，感受之内", "当一把椅子、一盏灯成为日常，设计才真正开始。重新寻找功能与情感之间的平衡。", "设计观察"},
		{"color-as-a-language", "让色彩成为一种语言", "从红、黄、蓝出发，理解色彩如何建立秩序，又如何打破秩序。", "色彩研究"},
		{"less-but-better", "少一点，却刚刚好", "删去多余的装饰，留下准确的比例。好的设计，总会给生活留出一些空间。", "生活方式"},
		{"typography-in-space", "文字也有自己的空间", "字形、行距与留白，不只是排版细节，也是阅读的节奏。", "视觉手记"},
		{"objects-with-character", "寻找物件的性格", "在简单的几何形态中，发现材料的触感与物件的独特表达。", "设计观察"},
		{"the-everyday-grid", "日常生活里的网格", "窗框、街角、书架与光线，让我们重新看见那些藏在日常里的构成。", "视觉手记"},
	}
	var postIDs []int64
	for index, row := range rows {
		post, err := repository.Create(t.Context(), content.PostInput{
			Type: content.TypePost, Status: content.StatusPublish, Slug: row.slug,
			Title: row.title, Excerpt: row.excerpt, AuthorName: "BauMeet 编辑部",
			Category: row.category, CommentStatus: "open",
			PublishedAt:   time.Date(2026, 11, 18-index, 9, 0, 0, 0, time.UTC),
			ContentSource: `<p>` + row.excerpt + `</p><h2>从观察开始</h2><p>一张桌子、一面窗、一束落在墙上的光，构成了日常的视觉秩序。设计并不总是增加什么，有时只是让已有的关系变得清晰。</p><p>试着放慢脚步，观察一个物件的轮廓、连接方式和使用痕迹。材料与形式之间，总有值得记录的细节。</p><blockquote><p>让功能成为起点，让感受保留余地。</p></blockquote><h2>形态与色彩的关系</h2><p>圆、三角形与方形可以是一套简单的语言。在相同的网格里改变比例与色彩，就能创造不同的节奏。</p><ul><li>用清楚的结构建立秩序。</li><li>让重点拥有足够的留白。</li><li>在真实使用中检验每个选择。</li></ul><h3>留给实践的空间</h3><p>这些文章来自独立的主题预览夹具。实际站点的文章、分类与作者由 NewPress 核心管理。</p><pre><code>form + function + feeling</code></pre><h2>回到日常</h2><p>设计最后会回到使用它的人。一个自然的动作，一段舒适的阅读，都可以成为判断设计是否合适的依据。</p>`,
		})
		if err != nil {
			t.Fatal(err)
		}
		postIDs = append(postIDs, post.ID)
	}
	if _, err := repository.SaveSeries(t.Context(), 0, content.Mutation{}, content.SeriesInput{Kind: content.SeriesKindSequence, Status: content.StatusPublish, Slug: "seeing-design", Title: "重新看见日常设计", Description: "从形态、色彩与使用出发，重新观察身边的设计。", PostIDs: postIDs[:3]}); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePage, Status: content.StatusPublish, Slug: "about", Title: "关于 BauMeet", ContentSource: "<h2>设计，让日常有趣一点。</h2><p>这里记录设计、生活与灵感的交汇。用简单的形状，讲述不简单的想法。</p>"}); err != nil {
		t.Fatal(err)
	}
	return repository
}

func bauMeetGET(h http.Handler, target string) *httptest.ResponseRecorder {
	// Browsers do not send document fragments in HTTP request targets.
	if parsed, err := url.Parse(target); err == nil {
		parsed.Fragment, parsed.RawFragment = "", ""
		if !parsed.IsAbs() && parsed.Host == "" {
			parsed.Scheme, parsed.Host = "https", "example.test"
		}
		target = parsed.String()
	}
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodGet, target, nil)
	r.RemoteAddr = "127.0.0.1:19119"
	h.ServeHTTP(w, r)
	return w
}

func bauMeetDocument(t *testing.T, body string) *html.Node {
	t.Helper()
	doc, err := html.Parse(strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func bauMeetWalk(node *html.Node, visit func(*html.Node)) {
	visit(node)
	for child := node.FirstChild; child != nil; child = child.NextSibling {
		bauMeetWalk(child, visit)
	}
}

func bauMeetAttributes(node *html.Node) map[string]string {
	attributes := map[string]string{}
	for _, attribute := range node.Attr {
		attributes[attribute.Key] = attribute.Val
	}
	return attributes
}

func bauMeetPostLinks(t *testing.T, body, prefix string) map[string]bool {
	t.Helper()
	links := map[string]bool{}
	bauMeetWalk(bauMeetDocument(t, body), func(node *html.Node) {
		if node.Type == html.ElementNode && node.Data == "a" {
			href := bauMeetAttributes(node)["href"]
			if strings.HasPrefix(href, prefix) {
				links[href] = true
			}
		}
	})
	return links
}

func TestBauMeetConfiguredNavigation(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	p := presentation.Fixtures()["empty"]
	p.Settings, p.Now = m.SettingsSnapshot().Values, time.Now()
	for _, location := range []string{"primary", "footer", "mobile"} {
		p.Navigation[location] = presentation.Menu{Configured: true}
	}
	render := func() string {
		t.Helper()
		var out bytes.Buffer
		if err := m.Render(&out, "home", p); err != nil {
			t.Fatal(err)
		}
		return out.String()
	}
	bauMeetWalk(bauMeetDocument(t, render()), func(node *html.Node) {
		if node.Type != html.ElementNode || node.Data != "nav" {
			return
		}
		attributes := bauMeetAttributes(node)
		if attributes["id"] != "primary-nav" && attributes["aria-label"] != "页脚导航" {
			return
		}
		bauMeetWalk(node, func(child *html.Node) {
			if child.Type == html.ElementNode && child.Data == "a" {
				t.Error("explicitly empty menu restored default navigation")
			}
		})
	})
	p.NavigationCSSURL = "/navigation.css?v=baumeet-fixture"
	p.Navigation["primary"] = presentation.Menu{Configured: true, Items: []presentation.Link{{ID: 41, Label: "定制栏目", URL: "/explore/", Children: []presentation.Link{{ID: 42, Label: "外部 <指南>", URL: "https://guide.example.test/", NewWindow: true, Rel: "ugc nofollow noopener noreferrer", Badge: presentation.NavigationBadge{Text: "<新>", Style: "outline", Placement: "inline", HideOnMobile: true}}}}}}
	p.Navigation["mobile"] = presentation.Menu{Configured: true, Items: []presentation.Link{{ID: 43, Label: "独立手机菜单", URL: "/pages/mobile-only"}}}
	p.Navigation["footer"] = presentation.Menu{Configured: true, Items: []presentation.Link{{ID: 44, Label: "定制页脚菜单", URL: "/pages/custom-footer"}}}
	body := render()
	for _, marker := range []string{"独立手机菜单", "定制页脚菜单", "/navigation.css?v=baumeet-fixture", "nav-item-42", `data-style="outline"`, `data-placement="inline"`, "nav-badge-mobile-hidden"} {
		if !strings.Contains(body, marker) {
			t.Errorf("configured navigation lost %q", marker)
		}
	}
	if strings.Contains(body, "外部 <指南>") || strings.Contains(body, "><新></") {
		t.Fatal("navigation labels or badges were not escaped")
	}
	found := false
	bauMeetWalk(bauMeetDocument(t, body), func(node *html.Node) {
		attributes := bauMeetAttributes(node)
		if node.Type == html.ElementNode && node.Data == "a" && attributes["href"] == "https://guide.example.test/" {
			found = true
			if attributes["target"] != "_blank" {
				t.Error("configured new-window target was dropped")
			}
			for _, rel := range []string{"ugc", "nofollow", "noopener", "noreferrer"} {
				if !strings.Contains(" "+attributes["rel"]+" ", " "+rel+" ") {
					t.Errorf("external navigation lost rel=%s", rel)
				}
			}
		}
	})
	if !found {
		t.Fatal("nested navigation destination was dropped")
	}
}

func TestBauMeetHomePaginationUsesCorePageSize(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	repository := content.NewMemoryRepository(false)
	for index := 0; index < 11; index++ {
		if _, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Title: fmt.Sprintf("needle %02d", index), Slug: fmt.Sprintf("baumeet-home-%02d", index), Category: "Research Lab", PublishedAt: time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)}); err != nil {
			t.Fatal(err)
		}
	}
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()))
	settings := s.siteSettings.Snapshot()
	settings.Settings.Reading.HomePosts = 8
	if _, fields, err := s.siteSettings.Save(settings.Revision, settings.Settings); err != nil || len(fields) != 0 {
		t.Fatal(fields, err)
	}
	h := s.routes()
	first := bauMeetGET(h, "/?q=needle&category=Research+Lab&sort=title")
	if first.Code != http.StatusOK {
		t.Fatalf("home: %d", first.Code)
	}
	links := bauMeetPostLinks(t, first.Body.String(), "/posts/baumeet-home-")
	if len(links) != 8 || !links["/posts/baumeet-home-07"] {
		t.Fatalf("theme truncated core home page size: %v", links)
	}
	next := ""
	bauMeetWalk(bauMeetDocument(t, first.Body.String()), func(node *html.Node) {
		attributes := bauMeetAttributes(node)
		if node.Type == html.ElementNode && node.Data == "a" && attributes["rel"] == "next" {
			next = attributes["href"]
		}
	})
	parsed, err := url.Parse(next)
	if err != nil || next == "" || parsed.Query().Get("page") != "2" || parsed.Query().Get("q") != "needle" || parsed.Query().Get("category") != "Research Lab" || parsed.Query().Get("sort") != "title" || parsed.Fragment != "latest" {
		t.Fatalf("homepage pagination missing or lost filters: %q", next)
	}
	second := bauMeetGET(h, next)
	links = bauMeetPostLinks(t, second.Body.String(), "/posts/baumeet-home-")
	if second.Code != http.StatusOK || len(links) != 3 || !links["/posts/baumeet-home-10"] || links["/posts/baumeet-home-00"] {
		t.Fatalf("second homepage page has gaps or duplicates: status=%d posts=%v", second.Code, links)
	}
}

func TestBauMeetAuthorSearchRetainsScopeAndCategory(t *testing.T) {
	_, _, identity, repository, _, owner := newPersistentAdminTestServer(t)
	author, _, _ := createAndLoginTestUser(t, identity, owner, "baumeet-author", "baumeet-author@example.test", "BauMeet 作者", "author")
	create := func(title, slug, category string, authorID int64, status string) {
		t.Helper()
		if _, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: status, Title: title, Slug: slug, Category: category, AuthorID: authorID, AuthorName: author.DisplayName, PublishedAt: time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)}); err != nil {
			t.Fatal(err)
		}
	}
	for index := 0; index < 13; index++ {
		create(fmt.Sprintf("needle %02d", index), fmt.Sprintf("baumeet-author-%02d", index), "Research Lab", author.ID, content.StatusPublish)
	}
	create("needle product", "baumeet-author-product", "Product News", author.ID, content.StatusPublish)
	create("needle foreign", "baumeet-foreign-owner", "Research Lab", owner.UserID, content.StatusPublish)
	create("needle private", "baumeet-author-private", "Research Lab", author.ID, content.StatusPrivate)
	m := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()), identity)
	h := s.routes()
	path := fmt.Sprintf("/authors/%d/", author.ID)
	w := bauMeetGET(h, path+"?q=needle&category=Research+Lab&sort=title")
	body := w.Body.String()
	if w.Code != http.StatusOK || strings.Contains(body, "baumeet-foreign-owner") || strings.Contains(body, "baumeet-author-private") || strings.Contains(body, "baumeet-author-product") {
		t.Fatalf("author search returned private, foreign or unfiltered results: %d", w.Code)
	}
	searchForms, categoryLinks, next := 0, 0, ""
	bauMeetWalk(bauMeetDocument(t, body), func(node *html.Node) {
		if node.Type != html.ElementNode {
			return
		}
		attributes := bauMeetAttributes(node)
		if node.Data == "form" {
			inputs := map[string]string{}
			bauMeetWalk(node, func(input *html.Node) {
				if input.Type == html.ElementNode && input.Data == "input" {
					attr := bauMeetAttributes(input)
					inputs[attr["name"]] = attr["value"]
				}
			})
			if _, ok := inputs["q"]; ok {
				searchForms++
				if (attributes["action"] != "" && attributes["action"] != path) || inputs["category"] != "research-lab" {
					t.Errorf("author search form lost scope/category: action=%q inputs=%v", attributes["action"], inputs)
				}
			}
		}
		if node.Data == "a" {
			parsed, err := url.Parse(attributes["href"])
			if err != nil {
				t.Fatal(err)
			}
			if attributes["rel"] == "next" {
				next = attributes["href"]
			}
			if strings.Contains(" "+attributes["class"]+" ", " filter-chip ") && parsed.Query().Get("category") != "" {
				categoryLinks++
				if (parsed.Path != "" && parsed.Path != path) || parsed.Query().Get("q") != "needle" {
					t.Errorf("author category link lost context: %s", attributes["href"])
				}
			}
		}
	})
	if searchForms == 0 || categoryLinks == 0 || next == "" {
		t.Fatalf("author search controls missing: forms=%d filters=%d next=%q", searchForms, categoryLinks, next)
	}
	parsed, _ := url.Parse(next)
	if parsed.Path != path || parsed.Query().Get("q") != "needle" || parsed.Query().Get("category") != "Research Lab" {
		t.Fatalf("author pagination lost context: %s", next)
	}
	second := bauMeetGET(h, next)
	if second.Code != http.StatusOK || !strings.Contains(second.Body.String(), "/posts/baumeet-author-12") || strings.Contains(second.Body.String(), "/posts/baumeet-author-00") {
		t.Fatal("author pagination did not return the second filtered page")
	}
}

func TestBauMeetSeriesPaginationBoundaries(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	repository := content.NewMemoryRepository(false)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()))
	h := s.routes()
	read := func(target string) (string, string, string) {
		t.Helper()
		w := bauMeetGET(h, target)
		if w.Code != http.StatusOK {
			t.Fatalf("series %s: status=%d", target, w.Code)
		}
		previous, next := "", ""
		bauMeetWalk(bauMeetDocument(t, w.Body.String()), func(node *html.Node) {
			if node.Type != html.ElementNode || node.Data != "a" {
				return
			}
			attributes := bauMeetAttributes(node)
			switch attributes["rel"] {
			case "prev":
				previous = attributes["href"]
			case "next":
				next = attributes["href"]
			}
		})
		return w.Body.String(), previous, next
	}
	for _, title := range []string{"empty", "one item"} {
		if title == "one item" {
			if _, err := repository.SaveSeries(t.Context(), 0, content.Mutation{}, content.SeriesInput{Kind: content.SeriesKindTopic, Status: content.StatusPublish, Title: "needle 00", Slug: "baumeet-series-00"}); err != nil {
				t.Fatal(err)
			}
		}
		body, previous, next := read("/series/?q=needle&kind=topic")
		if previous != "" || next != "" || strings.Contains(body, `aria-label="专题分页"`) {
			t.Errorf("%s series index exposed nonexistent pagination: previous=%q next=%q", title, previous, next)
		}
	}
	for index := 1; index < 25; index++ {
		if _, err := repository.SaveSeries(t.Context(), 0, content.Mutation{}, content.SeriesInput{Kind: content.SeriesKindTopic, Status: content.StatusPublish, Title: fmt.Sprintf("needle %02d", index), Slug: fmt.Sprintf("baumeet-series-%02d", index)}); err != nil {
			t.Fatal(err)
		}
	}
	body, previous, next := read("/series/?q=needle&kind=topic")
	if previous != "" || next == "" || len(bauMeetPostLinks(t, body, "/series/baumeet-series-")) != 24 {
		t.Fatalf("first series page has incorrect bounds: previous=%q next=%q", previous, next)
	}
	parsed, err := url.Parse(next)
	if err != nil || parsed.Path != "/series/" || parsed.Query().Get("page") != "2" || parsed.Query().Get("q") != "needle" || parsed.Query().Get("kind") != "topic" {
		t.Fatalf("series next page lost search/type filters: %q", next)
	}
	body, previous, next = read(next)
	if previous == "" || next != "" || len(bauMeetPostLinks(t, body, "/series/baumeet-series-")) != 1 {
		t.Fatalf("last series page has incorrect bounds: previous=%q next=%q", previous, next)
	}
	parsed, err = url.Parse(previous)
	if err != nil || parsed.Path != "/series/" || parsed.Query().Get("page") != "" || parsed.Query().Get("q") != "needle" || parsed.Query().Get("kind") != "topic" {
		t.Fatalf("series previous page lost search/type filters: %q", previous)
	}
}

func TestBauMeetReadingSeriesOmitsMissingNeighbors(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, bauMeetFixtureContent(t), m, plugin.NewManager(t.TempDir()))
	h := s.routes()
	for _, row := range []struct {
		slug      string
		neighbors []string
	}{
		{"form-follows-feeling", []string{"/posts/color-as-a-language"}},
		{"color-as-a-language", []string{"/posts/form-follows-feeling", "/posts/less-but-better"}},
		{"less-but-better", []string{"/posts/color-as-a-language"}},
	} {
		w := bauMeetGET(h, "/posts/"+row.slug)
		if w.Code != http.StatusOK {
			t.Fatalf("reading series %s: %d", row.slug, w.Code)
		}
		links := map[string]bool{}
		bauMeetWalk(bauMeetDocument(t, w.Body.String()), func(node *html.Node) {
			if node.Type != html.ElementNode || node.Data != "nav" || bauMeetAttributes(node)["aria-label"] != "专题阅读" {
				return
			}
			bauMeetWalk(node, func(anchor *html.Node) {
				if anchor.Type == html.ElementNode && anchor.Data == "a" {
					href := bauMeetAttributes(anchor)["href"]
					if href == "" || href == "/posts/" || href == "/posts" {
						t.Errorf("reading series %s exposed an empty-slug neighbor: %q", row.slug, href)
					}
					links[href] = true
				}
			})
		})
		if len(links) != len(row.neighbors) {
			t.Errorf("reading series %s has incorrect neighbor bounds: %v", row.slug, links)
		}
		for _, expected := range row.neighbors {
			if !links[expected] {
				t.Errorf("reading series %s lost published neighbor %s", row.slug, expected)
			}
		}
	}
}

func TestBauMeetArchiveSearchPreservesOnlyCategories(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	repository := content.NewMemoryRepository(false)
	category, err := repository.CreateTerm(t.Context(), content.TermInput{Taxonomy: content.TaxonomyCategory, Name: "设计分类", Slug: "设计分类"})
	if err != nil {
		t.Fatal(err)
	}
	tag, err := repository.CreateTerm(t.Context(), content.TermInput{Taxonomy: content.TaxonomyTag, Name: "设计分类", Slug: "设计分类"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Title: "needle archive", Slug: "baumeet-archive", CategoryIDs: []int64{category.ID}, TagNames: []string{tag.Name}, PublishedAt: time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)}); err != nil {
		t.Fatal(err)
	}
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()))
	h := s.routes()
	for _, row := range []struct{ path, category string }{
		{"/categories/" + url.PathEscape(category.Slug) + "/", category.Slug},
		{"/tags/" + url.PathEscape(tag.Slug) + "/", ""},
	} {
		w := bauMeetGET(h, row.path)
		if w.Code != http.StatusOK {
			t.Fatalf("archive %s: %d", row.path, w.Code)
		}
		forms := 0
		bauMeetWalk(bauMeetDocument(t, w.Body.String()), func(node *html.Node) {
			if node.Type != html.ElementNode || node.Data != "form" {
				return
			}
			inputs := map[string]string{}
			bauMeetWalk(node, func(input *html.Node) {
				if input.Type == html.ElementNode && input.Data == "input" {
					attributes := bauMeetAttributes(input)
					inputs[attributes["name"]] = attributes["value"]
				}
			})
			if _, ok := inputs["q"]; !ok {
				return
			}
			forms++
			if bauMeetAttributes(node)["action"] != "/explore/" || inputs["category"] != row.category {
				t.Errorf("archive search confused tag/category or lost Unicode slug on %s: %v", row.path, inputs)
			}
		})
		if forms != 2 {
			t.Errorf("archive %s: expected inline and dialog search, got %d", row.path, forms)
		}
	}
	w := bauMeetGET(h, "/explore/?q=needle")
	categoryLinks := 0
	bauMeetWalk(bauMeetDocument(t, w.Body.String()), func(node *html.Node) {
		attributes := bauMeetAttributes(node)
		if node.Type != html.ElementNode || node.Data != "a" || !strings.Contains(" "+attributes["class"]+" ", " filter-chip ") {
			return
		}
		parsed, err := url.Parse(attributes["href"])
		if err == nil && parsed.Query().Get("category") != "" {
			categoryLinks++
			if parsed.Path != "/explore/" || parsed.Query().Get("q") != "needle" {
				t.Errorf("explore category filter lost keyword or used archive-only route: %q", attributes["href"])
			}
		}
	})
	if categoryLinks == 0 {
		t.Fatal("explore category filtering is missing")
	}
}

func TestBauMeetSEOUsesCoreSocialProjection(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	repository := content.NewMemoryRepository(false)
	published := time.Date(2025, 2, 3, 4, 5, 6, 0, time.UTC)
	if _, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Title: "SEO <设计>", Slug: "baumeet-seo", CoverURL: "/images/baumeet-test-cover.webp", PublishedAt: published}); err != nil {
		t.Fatal(err)
	}
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()))
	w := bauMeetGET(s.routes(), "/posts/baumeet-seo")
	if w.Code != http.StatusOK {
		t.Fatalf("SEO page: %d", w.Code)
	}
	meta := map[string]string{}
	bauMeetWalk(bauMeetDocument(t, w.Body.String()), func(node *html.Node) {
		if node.Type == html.ElementNode && node.Data == "meta" {
			attributes := bauMeetAttributes(node)
			meta[attributes["property"]] = attributes["content"]
		}
	})
	for property, expected := range map[string]string{
		"og:type":                "article",
		"og:image":               "https://example.test/images/baumeet-test-cover.webp",
		"article:published_time": published.Format(time.RFC3339),
	} {
		if meta[property] != expected {
			t.Errorf("SEO %s=%q, expected core projection %q", property, meta[property], expected)
		}
	}
	if meta["article:modified_time"] == "" || !strings.Contains(meta["og:image:alt"], "SEO <设计>") {
		t.Fatal("core SEO metadata missing modification time or escaped image alt")
	}
}

func TestBauMeetVerificationProjectsAndProtectsCommentForm(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, bauMeetFixtureContent(t), m, plugin.NewManager(t.TempDir()))
	settings := s.siteSettings.Snapshot()
	settings.Settings.Discussion.RequireLogin = false
	if _, fields, err := s.siteSettings.Save(settings.Revision, settings.Settings); err != nil || len(fields) != 0 {
		t.Fatal(fields, err)
	}
	store, err := verification.NewStore("")
	if err != nil {
		t.Fatal(err)
	}
	s.SetVerification(store)
	enableTestVerification(t, s)
	h := s.routes()
	remote := "198.51.100.87:4000"
	page := serveCommentRequest(h, nil, http.MethodGet, "https://example.test/posts/form-follows-feeling", "", "", remote)
	if page.Code != http.StatusOK || !strings.Contains(page.Body.String(), "/js/verification.js") || !strings.Contains(page.Body.String(), "data-comment-form") || strings.Contains(page.Body.String(), "fixture-private-secret") {
		t.Fatal("verification projection did not load the theme adapter safely")
	}
	form := url.Values{"form_token": {extractCommentToken(t, page.Body.String())}, "parent_id": {"0"}, "website": {""}, "author_name": {"测试访客"}, "email": {"baumeet-reader@example.test"}, "content": {"这是一条经过验证的测试评论。"}}
	denied := servePublicCommentForm(h, "form-follows-feeling", form, "https://example.test", remote)
	if denied.Code != http.StatusUnprocessableEntity {
		t.Fatalf("unverified native comment form bypassed core protection: %d", denied.Code)
	}
	proofRequest := httptest.NewRequest(http.MethodPost, "https://example.test/api/v1/verification/verify", strings.NewReader(`{"scene":"comment","proof":{"token":"comment:baumeet"}}`))
	proofRequest.RemoteAddr = remote
	proofRequest.Header.Set("Content-Type", "application/json")
	proofRequest.Header.Set("Origin", "https://example.test")
	proofResponse := httptest.NewRecorder()
	h.ServeHTTP(proofResponse, proofRequest)
	var proof struct{ Token string }
	if proofResponse.Code != http.StatusOK || json.Unmarshal(proofResponse.Body.Bytes(), &proof) != nil || proof.Token == "" {
		t.Fatalf("comment verification failed: %d", proofResponse.Code)
	}
	form.Set("verification_token", proof.Token)
	accepted := servePublicCommentForm(h, "form-follows-feeling", form, "https://example.test", remote)
	if accepted.Code != http.StatusSeeOther {
		t.Fatalf("verified comment form failed: %d %s", accepted.Code, accepted.Body.String())
	}
}

func TestBauMeetPublicHTTPAndAssets(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", SiteTagline: "设计，让日常有趣一点。", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, bauMeetFixtureContent(t), m, plugin.NewManager(t.TempDir()))
	h := s.routes()
	assets := map[string]bool{}
	for _, row := range []struct {
		route, expected string
		status          int
	}{
		{"/", "BauMeet", http.StatusOK},
		{"/explore/", "<title>发现内容 · BauMeet</title>", http.StatusOK},
		{"/explore/?q=unmatched-bau-meet-query", "<main", http.StatusOK},
		{"/posts/form-follows-feeling", "从观察开始", http.StatusOK},
		{"/pages/about", "设计，让日常有趣一点。", http.StatusOK},
		{"/series/", "重新看见日常设计", http.StatusOK},
		{"/series/seeing-design/", "形式之外，感受之内", http.StatusOK},
		{"/does-not-exist-bau-meet", "<main", http.StatusNotFound},
	} {
		t.Run(row.route, func(t *testing.T) {
			w := bauMeetGET(h, row.route)
			body := w.Body.String()
			if w.Code != row.status || !strings.Contains(body, row.expected) {
				t.Fatalf("%s: status=%d expected=%q body=%.1200s", row.route, w.Code, row.expected, body)
			}
			if strings.Contains(body, "#ZgotmplZ") || strings.Contains(body, "<no value>") {
				t.Fatal("template leaked unresolved or unsafe values")
			}
			counts := map[string]int{}
			mainText := 0
			bauMeetWalk(bauMeetDocument(t, body), func(node *html.Node) {
				if node.Type == html.ElementNode {
					counts[node.Data]++
					for _, attribute := range node.Attr {
						if (attribute.Key == "src" || attribute.Key == "href") && strings.HasPrefix(attribute.Val, "/theme-assets/baumeet/") {
							assets[attribute.Val] = true
						}
					}
				}
				if node.Type == html.TextNode {
					for parent := node.Parent; parent != nil; parent = parent.Parent {
						if parent.Type == html.ElementNode && parent.Data == "main" {
							mainText += len(strings.TrimSpace(node.Data))
							break
						}
					}
				}
			})
			if counts["main"] != 1 || counts["h1"] != 1 || counts["nav"] == 0 || counts["a"] < 2 || mainText < 12 {
				t.Fatalf("server-rendered content is not meaningfully navigable without JavaScript: tags=%v text=%d", counts, mainText)
			}
			if row.route == "/pages/about" && strings.Contains(body, `action="/posts/`) {
				t.Fatal("independent page acquired a post comment form")
			}
		})
	}
	if len(assets) == 0 {
		t.Fatal("theme pages did not reference any theme-scoped assets")
	}
	if cover := m.Active().Cover; cover != "" {
		assets[m.AssetURL(strings.TrimPrefix(cover, "assets/"))] = true
	}
	for asset := range assets {
		w := bauMeetGET(h, asset)
		if w.Code != http.StatusOK || w.Body.Len() == 0 || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
			t.Errorf("theme asset %s: status=%d cache=%q bytes=%d", asset, w.Code, w.Header().Get("Cache-Control"), w.Body.Len())
		}
		if strings.HasPrefix(w.Header().Get("Content-Type"), "text/css") {
			base, err := url.Parse(asset)
			if err != nil {
				t.Fatal(err)
			}
			for _, match := range regexp.MustCompile(`url\(["']?([^"')]+)["']?\)`).FindAllStringSubmatch(w.Body.String(), -1) {
				reference, err := url.Parse(match[1])
				if err != nil || reference.IsAbs() || strings.HasPrefix(match[1], "#") {
					continue
				}
				resolved := base.ResolveReference(reference).String()
				response := bauMeetGET(h, resolved)
				if response.Code != http.StatusOK || !strings.Contains(response.Header().Get("Cache-Control"), "immutable") {
					t.Errorf("CSS asset %s resolved from %s: status=%d", resolved, asset, response.Code)
				}
			}
		}
	}
	for _, route := range []string{"/admin/"} {
		w := bauMeetGET(h, route)
		if w.Code != http.StatusOK && w.Code != http.StatusSeeOther && w.Code != http.StatusFound {
			t.Fatalf("core fallback %s: %d", route, w.Code)
		}
		if strings.Contains(w.Body.String(), "/theme-assets/baumeet/") {
			t.Fatalf("theme presentation leaked into core-owned %s", route)
		}
	}
}

func TestBauMeetEscapingPreviewAndDisabledModules(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	p := presentation.Fixtures()["article"]
	p.Settings, p.ThemeClass, p.Now = m.SettingsSnapshot().Values, m.SettingsBodyClasses(), time.Now()
	p.Site.Title = `<script>alert("site")</script>`
	p.Post.Title = `<img src=x onerror=alert("title")>`
	p.Post.ContentHTML = `<p>可阅读的净化正文</p><script>alert("body")</script>`
	p.Modules = map[string]bool{"comments": false, "series": false, "community": false}
	p.ReadingSeries = []presentation.SeriesReading{{Series: presentation.Series{Title: "PRIVATE-SERIES-FIXTURE", URL: "/series/private-fixture/"}}}
	var out bytes.Buffer
	if err := m.Render(&out, "single", p); err != nil {
		t.Fatal(err)
	}
	body := out.String()
	if strings.Contains(body, `<script>alert(`) || strings.Contains(body, `<img src=x onerror=`) || !strings.Contains(body, "可阅读的净化正文") || !strings.Contains(body, "&lt;img") {
		t.Fatal("untrusted titles or body HTML crossed escaping/sanitization boundaries")
	}
	if strings.Contains(body, `action="/posts/hello/comments"`) || strings.Contains(body, "PRIVATE-SERIES-FIXTURE") {
		t.Fatal("disabled comments or series module still rendered interactions")
	}
	p = presentation.Fixtures()["preview"]
	p.Settings, p.Now = m.SettingsSnapshot().Values, time.Now()
	p.Modules = map[string]bool{"comments": true, "series": true}
	p.VerificationEnabled = true
	p.Post.CoverURL = "/images/private-preview.webp"
	p.Site.SocialImageURL = "https://example.test/images/private-preview.webp"
	p.Preview.EditorURL = "/admin/posts/1/"
	p.ReadingSeries = []presentation.SeriesReading{{Series: presentation.Series{Title: "PRIVATE-SERIES-FIXTURE", URL: "/series/private-fixture/"}}}
	out.Reset()
	if err := m.Render(&out, "single", p); err != nil {
		t.Fatal(err)
	}
	body = out.String()
	if !strings.Contains(body, "noindex,nofollow") || !strings.Contains(body, "no-referrer") || !strings.Contains(body, "预览") || strings.Contains(body, `action="/posts/hello/comments"`) || strings.Contains(body, `rel="canonical"`) || strings.Contains(body, `property="og:image"`) || strings.Contains(body, "PRIVATE-SERIES-FIXTURE") || strings.Contains(body, "/js/verification.js") {
		t.Fatal("draft preview lost privacy metadata or exposed public interactions")
	}
}

func TestBauMeetSettingsDefaultsAndRoundTrip(t *testing.T) {
	m := bauMeetFixtureTheme(t)
	initial := m.SettingsSnapshot()
	if initial.Theme != "baumeet" || len(initial.Values) == 0 {
		t.Fatal("theme did not load default settings")
	}
	data, err := os.ReadFile(filepath.Join(os.Getenv("NEWPRESS_BAUMEET_SOURCE"), "settings.schema.json"))
	if err != nil {
		t.Fatal(err)
	}
	var schema struct {
		Properties map[string]struct {
			Default any `json:"default"`
		} `json:"properties"`
	}
	if err := json.Unmarshal(data, &schema); err != nil {
		t.Fatal(err)
	}
	for key, property := range schema.Properties {
		got, _ := json.Marshal(initial.Values[key])
		want, _ := json.Marshal(property.Default)
		if !bytes.Equal(got, want) {
			t.Fatalf("default %s = %s, want %s", key, got, want)
		}
	}
	renderHome := func(values map[string]any) string {
		t.Helper()
		p := presentation.Fixtures()["empty"]
		p.Settings, p.Now = values, time.Now()
		p.Site.IconURL = "/core-assets/baumeet-fixture-icon.webp"
		var out bytes.Buffer
		if err := m.Render(&out, "home", p); err != nil {
			t.Fatal(err)
		}
		return out.String()
	}
	defaultBody := renderHome(initial.Values)
	for _, class := range []string{"composition-lab", "join-section"} {
		bauMeetWalk(bauMeetDocument(t, defaultBody), func(node *html.Node) {
			if node.Type == html.ElementNode && strings.Contains(" "+bauMeetAttributes(node)["class"]+" ", " "+class+" ") {
				t.Errorf("default home unexpectedly rendered optional %s", class)
			}
		})
	}
	hidden := m.SettingsSnapshot().Values
	hidden["show_hero"], hidden["use_site_icon"] = false, false
	headings, geometricBrands, favicons := 0, 0, 0
	bauMeetWalk(bauMeetDocument(t, renderHome(hidden)), func(node *html.Node) {
		if node.Type != html.ElementNode {
			return
		}
		attributes := bauMeetAttributes(node)
		classes := " " + attributes["class"] + " "
		if node.Data == "h1" {
			headings++
		}
		if strings.Contains(classes, " hero ") || strings.Contains(classes, " brand-logo ") {
			t.Errorf("disabled hero/site-icon preference was ignored: %s", attributes["class"])
		}
		if strings.Contains(classes, " brand-mark ") {
			geometricBrands++
		}
		if node.Data == "link" && attributes["rel"] == "icon" && attributes["href"] == "/core-assets/baumeet-fixture-icon.webp" {
			favicons++
		}
	})
	if headings != 1 || geometricBrands == 0 || favicons != 1 {
		t.Fatalf("hidden hero/icon fallback broke semantics: h1=%d geometricBrands=%d favicons=%d", headings, geometricBrands, favicons)
	}
	values := m.SettingsSnapshot().Values
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	changed := false
	for _, key := range keys {
		if value, ok := values[key].(bool); ok {
			values[key], changed = !value, true
			break
		}
	}
	if !changed {
		t.Fatal("theme should expose at least one accessible motion or display preference")
	}
	preview, _, _, fields := m.PreviewSettings(values)
	if len(fields) != 0 || reflect.DeepEqual(preview.Values, initial.Values) {
		t.Fatalf("candidate settings rejected or ignored: %v", fields)
	}
	if !reflect.DeepEqual(m.SettingsSnapshot().Values, initial.Values) {
		t.Fatal("preview persisted candidate settings")
	}
	saved, fields, err := m.SaveSettingsRevision(initial.Revision, values)
	if err != nil || len(fields) != 0 || !reflect.DeepEqual(saved.Values, preview.Values) {
		t.Fatalf("settings save failed: %v %v", fields, err)
	}
	if _, _, err := m.SaveSettingsRevision(initial.Revision, initial.Values); !errors.Is(err, theme.ErrSettingsRevisionConflict) {
		t.Fatalf("stale settings save bypassed revision protection: %v", err)
	}
	if err := m.Load(); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(m.SettingsSnapshot().Values, saved.Values) {
		t.Fatal("settings did not survive reload")
	}
	var exported bytes.Buffer
	if err := m.ExportSettings(&exported); err != nil {
		t.Fatal(err)
	}
	reset, err := m.ResetSettingsRevision(m.SettingsSnapshot().Revision)
	if err != nil || !reflect.DeepEqual(reset.Values, initial.Values) {
		t.Fatalf("defaults did not restore: %v", err)
	}
	imported, fields, err := m.ImportSettingsRevision(bytes.NewReader(exported.Bytes()), reset.Revision)
	if err != nil || len(fields) != 0 || !reflect.DeepEqual(imported.Values, saved.Values) {
		t.Fatalf("export/import lost settings: %v %v", fields, err)
	}
	invalid := m.SettingsSnapshot().Values
	invalid["undeclared_baumeet_test_setting"] = true
	if _, _, _, fields := m.PreviewSettings(invalid); len(fields) == 0 {
		t.Fatal("unknown settings were accepted")
	}
}

func TestBauMeetInteractiveUI(t *testing.T) {
	if os.Getenv("NEWPRESS_BAUMEET_UI") != "1" {
		t.Skip("opt-in isolated browser fixture")
	}
	m := bauMeetFixtureTheme(t)
	if raw := os.Getenv("NEWPRESS_BAUMEET_UI_SETTINGS"); raw != "" {
		var patch map[string]any
		if err := json.Unmarshal([]byte(raw), &patch); err != nil {
			t.Fatalf("NEWPRESS_BAUMEET_UI_SETTINGS must be a JSON settings object: %v", err)
		}
		current := m.SettingsSnapshot()
		for key, value := range patch {
			current.Values[key] = value
		}
		if _, fields, err := m.SaveSettingsRevision(current.Revision, current.Values); err != nil || len(fields) > 0 {
			t.Fatalf("UI settings patch: %v %v", fields, err)
		}
	}
	_, _, identity, _, _, owner := newPersistentAdminTestServer(t)
	_, _, reader := createAndLoginTestUser(t, identity, owner, "baumeet-reader", "baumeet-reader@example.test", "主题读者", "subscriber")
	repository := bauMeetFixtureContent(t)
	if _, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Slug: "account-workflow", Title: "从阅读到收藏", AuthorID: owner.UserID, AuthorName: owner.Label(), ContentSource: "<p>这篇文章用于检查收藏、点赞、关注与个人中心的同步。</p>", CommentStatus: "open", PublishedAt: time.Now().Add(-time.Hour)}); err != nil {
		t.Fatal(err)
	}
	s := New(config.Config{SiteTitle: "BauMeet", SiteTagline: "设计，让日常有趣一点。", PublicURL: "http://127.0.0.1:19119", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()), identity)
	registration := site.DefaultRegistrationPolicy()
	registration.EmailVerification = false
	setEnhancedRegistration(t, s, "open", registration)
	bauMeetSeedModules(t, s, owner)
	_, _, coin := progressionHTTPStore(t, s)
	coinSettings, err := coin.Settings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	coinSettings.RequireVerifiedEmail = false
	coinSettings.CheckInEnabled = true
	coinSettings, err = coin.UpdateSettings(t.Context(), coinSettings.Version, coinSettings)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := coin.Adjust(t.Context(), virtualcurrency.Adjustment{ActorID: owner.UserID, UserID: reader.UserID, Delta: 5000, ExpectedVersion: coinSettings.Version, RequestID: "baumeet-preview-funds", Reason: "主题预览测试余额"}); err != nil {
		t.Fatal(err)
	}
	snapshot := s.siteSettings.Snapshot()
	snapshot.Settings.Discussion.RequireLogin = false
	if _, fields, err := s.siteSettings.Save(snapshot.Revision, snapshot.Settings); err != nil || len(fields) > 0 {
		t.Fatal(fields, err)
	}
	if _, err := s.comments.Create(t.Context(), comment.CreateInput{PostID: 1, AuthorName: "一位设计爱好者", AuthorEmail: "reader@example.test", ContentSource: "喜欢这种简洁的构成，也期待更多关于材料与日常物件的观察。", Status: comment.StatusApproved}); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:19119")
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /fixture/cover.svg", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/svg+xml")
		w.Header().Set("Cache-Control", "no-store")
		fmt.Fprint(w, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 640"><rect width="1280" height="640" fill="#efe9d9"/><circle cx="430" cy="320" r="230" fill="#df3d30"/><path d="M640 80 1020 560H260Z" fill="#efc64a"/><rect x="740" y="190" width="300" height="300" fill="#3153aa"/></svg>`)
	})
	mux.HandleFunc("GET /fixture/login/{role}", func(w http.ResponseWriter, r *http.Request) {
		cookie := http.Cookie{Name: auth.CookieName, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode}
		username, password := "baumeet-reader", "Account password for baumeet-reader 2026"
		switch r.PathValue("role") {
		case "owner":
			username, password = "owner", "Persistent owner password 2026"
		case "guest":
			cookie.Value, cookie.MaxAge = "", -1
		case "reader":
		default:
			http.NotFound(w, r)
			return
		}
		if r.PathValue("role") != "guest" {
			token, _, err := identity.AuthenticateContext(r.Context(), "baumeet-ui-"+username, username, password)
			if err != nil {
				http.Error(w, "fixture login failed", http.StatusInternalServerError)
				return
			}
			cookie.Value = token
		}
		http.SetCookie(w, &cookie)
		http.Redirect(w, r, "/community/", http.StatusSeeOther)
	})
	mux.Handle("/", s.routes())
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go server.Serve(listener)
	defer server.Close()
	t.Log("BauMeet isolated preview: http://127.0.0.1:19119/")
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-t.Context().Done():
			return
		case <-ticker.C:
			if stop := os.Getenv("NEWPRESS_BAUMEET_UI_STOP"); stop != "" {
				if _, err := os.Stat(stop); err == nil {
					return
				}
			}
		}
	}
}
