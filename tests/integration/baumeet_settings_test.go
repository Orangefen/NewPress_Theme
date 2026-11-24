package httpserver

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/html"
	"newpress.local/newpress/internal/content"
)

// Use core persistence, presentation projection and HTTP routes together. In
// particular, populated fields prevent a missing fixture from passing a false
// toggle assertion, and the uncovered post exercises the geometric fallback.
func bauMeetDisplayFixture(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	s, h, _, repository, _, owner := newPersistentAdminTestServer(t)
	bauMeetUseTheme(t, s)
	category, err := repository.CreateTerm(t.Context(), content.TermInput{Taxonomy: content.TaxonomyCategory, Name: "设置测试分类", Slug: "settings-category"})
	if err != nil {
		t.Fatal(err)
	}
	tag, err := repository.CreateTerm(t.Context(), content.TermInput{Taxonomy: content.TaxonomyTag, Name: "设置测试标签", Slug: "settings-tag"})
	if err != nil {
		t.Fatal(err)
	}
	var ids []int64
	for i, slug := range []string{"settings-covered", "settings-uncovered"} {
		cover := ""
		if i == 0 {
			cover = "/images/baumeet-settings-cover.webp"
		}
		post, err := repository.Create(t.Context(), content.PostInput{
			Type: content.TypePost, Status: content.StatusPublish, Slug: slug,
			Title: "设置回归文章 " + slug, Excerpt: "设置测试摘要 " + slug,
			ContentSource: "<h2>设置测试第一节</h2><p>正文保留标记。</p><h3>设置测试第二节</h3><p>完整正文。</p>",
			CoverURL:      cover, AuthorID: owner.UserID, AuthorName: owner.Label(),
			CategoryIDs: []int64{category.ID}, TagNames: []string{tag.Name},
			PublishedAt: time.Date(2025, 11, 19-i, 9, 0, 0, 0, time.UTC),
		})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, post.ID)
	}
	if _, err := repository.SaveSeries(t.Context(), 0, content.Mutation{}, content.SeriesInput{
		Kind: content.SeriesKindSequence, Status: content.StatusPublish,
		Slug: "settings-series", Title: "设置测试专题", Description: "设置测试专题说明",
		CoverURL: "/images/baumeet-settings-series.webp", PostIDs: ids,
	}); err != nil {
		t.Fatal(err)
	}
	settings := s.siteSettings.Snapshot()
	if settings.Settings.Modules == nil {
		settings.Settings.Modules = map[string]bool{}
	}
	settings.Settings.Modules["series"] = true
	if _, fields, err := s.siteSettings.Save(settings.Revision, settings.Settings); err != nil || len(fields) != 0 {
		t.Fatal("enable series fixture", fields, err)
	}
	return s, h
}

func bauMeetDisplaySave(t *testing.T, s *Server, changes map[string]any) {
	t.Helper()
	snapshot := s.themes.SettingsSnapshot()
	for key, value := range changes {
		snapshot.Values[key] = value
	}
	if _, fields, err := s.themes.SaveSettingsRevision(snapshot.Revision, snapshot.Values); err != nil || len(fields) != 0 {
		t.Fatal("save display settings", changes, fields, err)
	}
}

func bauMeetDisplayPage(t *testing.T, h http.Handler, path string) *html.Node {
	t.Helper()
	return bauMeetDocument(t, bauMeetModuleHTML(t, bauMeetGET(h, path), path))
}

func bauMeetDisplayClass(node *html.Node, class string) bool {
	if node.Type != html.ElementNode {
		return false
	}
	for _, item := range strings.Fields(bauMeetAttributes(node)["class"]) {
		if item == class {
			return true
		}
	}
	return false
}

func bauMeetDisplayFind(root *html.Node, match func(*html.Node) bool) []*html.Node {
	var found []*html.Node
	bauMeetWalk(root, func(node *html.Node) {
		if node.Type == html.ElementNode && match(node) {
			found = append(found, node)
		}
	})
	return found
}

func bauMeetDisplayText(root *html.Node) string {
	var text strings.Builder
	bauMeetWalk(root, func(node *html.Node) {
		if node.Type == html.TextNode {
			text.WriteString(node.Data)
		}
	})
	return text.String()
}

func bauMeetDisplayCard(t *testing.T, root *html.Node, href string) *html.Node {
	t.Helper()
	cards := bauMeetDisplayFind(root, func(node *html.Node) bool {
		if node.Data != "article" || !bauMeetDisplayClass(node, "post-card") {
			return false
		}
		return len(bauMeetDisplayFind(node, func(child *html.Node) bool {
			return child.Data == "a" && bauMeetAttributes(child)["href"] == href
		})) != 0
	})
	if len(cards) != 1 {
		t.Fatalf("fixture card %s: got %d, want 1", href, len(cards))
	}
	return cards[0]
}

func bauMeetDisplayClassCount(root *html.Node, class string) int {
	return len(bauMeetDisplayFind(root, func(node *html.Node) bool { return bauMeetDisplayClass(node, class) }))
}

func TestBauMeetDisplaySettingsCardsHTTP(t *testing.T) {
	s, h := bauMeetDisplayFixture(t)
	for _, mode := range []string{"all", "real", "none"} {
		t.Run("cover-"+mode, func(t *testing.T) {
			bauMeetDisplaySave(t, s, map[string]any{"card_cover": mode})
			for _, path := range []string{"/", "/explore/?q=settings"} {
				doc := bauMeetDisplayPage(t, h, path)
				for _, slug := range []string{"settings-covered", "settings-uncovered"} {
					card := bauMeetDisplayCard(t, doc, "/posts/"+slug)
					wantCover := mode == "all" || mode == "real" && slug == "settings-covered"
					if got := bauMeetDisplayClassCount(card, "post-cover"); got != bauMeetDisplayCount(wantCover) {
						t.Errorf("%s %s cover count = %d, want %d", path, slug, got, bauMeetDisplayCount(wantCover))
					}
					if bauMeetDisplayClass(card, "post-card-no-cover") == wantCover {
						t.Error("cover layout class disagrees with rendered cover", path, slug)
					}
					images := bauMeetDisplayFind(card, func(n *html.Node) bool { return n.Data == "img" })
					if got, want := len(images), bauMeetDisplayCount(wantCover && slug == "settings-covered"); got != want {
						t.Errorf("%s %s real images = %d, want %d", path, slug, got, want)
					}
					if got, want := bauMeetDisplayClassCount(card, "card-art"), bauMeetDisplayCount(wantCover && slug == "settings-uncovered"); got != want {
						t.Errorf("%s %s fallback art = %d, want %d", path, slug, got, want)
					}
				}
			}
			series := bauMeetDisplayCard(t, bauMeetDisplayPage(t, h, "/series/"), "/series/settings-series/")
			if got, want := bauMeetDisplayClassCount(series, "post-cover"), bauMeetDisplayCount(mode != "none"); got != want {
				t.Errorf("series cover = %d, want %d", got, want)
			}
		})
	}
	bauMeetDisplaySave(t, s, map[string]any{"card_cover": "all"})
	features := []struct {
		key   string
		match func(*html.Node) bool
	}{
		{"show_card_category", func(n *html.Node) bool { return bauMeetDisplayClass(n, "category-label") }},
		{"show_card_date", func(n *html.Node) bool { return n.Data == "time" }},
		{"show_card_excerpt", func(n *html.Node) bool { return bauMeetDisplayClass(n, "post-excerpt") }},
		{"show_card_author", func(n *html.Node) bool { return bauMeetDisplayClass(n, "author-dot") }},
	}
	for _, feature := range features {
		t.Run(feature.key, func(t *testing.T) {
			for _, enabled := range []bool{false, true} {
				bauMeetDisplaySave(t, s, map[string]any{feature.key: enabled})
				for _, path := range []string{"/", "/explore/?q=settings"} {
					card := bauMeetDisplayCard(t, bauMeetDisplayPage(t, h, path), "/posts/settings-covered")
					for _, check := range features {
						want := enabled || check.key != feature.key
						if got := len(bauMeetDisplayFind(card, check.match)); got != bauMeetDisplayCount(want) {
							t.Errorf("%s %s=%t changed %s: count %d, want %d", path, feature.key, enabled, check.key, got, bauMeetDisplayCount(want))
						}
					}
					if bauMeetDisplayClassCount(card, "read-link") != 1 || !strings.Contains(bauMeetDisplayText(card), "设置回归文章 settings-covered") {
						t.Error("metadata toggle removed title or reading destination", path)
					}
				}
			}
		})
	}
}

func TestBauMeetDisplaySettingsArticleHTTP(t *testing.T) {
	s, h := bauMeetDisplayFixture(t)
	features := []struct{ key, class string }{
		{"show_article_meta", "article-meta"}, {"show_article_excerpt", "article-excerpt"},
		{"show_article_cover", "article-cover"}, {"show_article_tags", "article-tags"},
		{"show_article_series", "reading-series"}, {"show_toc", "article-toc"},
		{"show_reading_progress", "reading-progress"},
	}
	assertPage := func(t *testing.T, disabled map[string]any) {
		t.Helper()
		doc := bauMeetDisplayPage(t, h, "/posts/settings-covered")
		for _, feature := range features {
			want := disabled[feature.key] != false
			if got := bauMeetDisplayClassCount(doc, feature.class); got != bauMeetDisplayCount(want) {
				t.Errorf("%s DOM count = %d, want %d", feature.key, got, bauMeetDisplayCount(want))
			}
		}
		headers := bauMeetDisplayFind(doc, func(n *html.Node) bool { return bauMeetDisplayClass(n, "article-header") })
		if len(headers) != 1 {
			t.Fatal("article header disappeared")
		}
		if !strings.Contains(bauMeetDisplayText(headers[0]), "设置测试分类") {
			t.Error("article category disappeared with metadata preference")
		}
		meta := bauMeetDisplayFind(headers[0], func(n *html.Node) bool { return bauMeetDisplayClass(n, "article-meta") })
		if got, want := len(meta), bauMeetDisplayCount(disabled["show_article_meta"] != false); got != want {
			t.Errorf("author/date metadata count = %d, want %d", got, want)
		}
		contents := bauMeetDisplayFind(doc, func(n *html.Node) bool { return bauMeetDisplayClass(n, "reading-content") })
		if len(contents) != 1 || !strings.Contains(bauMeetDisplayText(contents[0]), "正文保留标记。") || !strings.Contains(bauMeetDisplayText(headers[0]), "设置回归文章 settings-covered") {
			t.Error("display preference removed article title or body")
		}
	}
	// Establish that all populated features are initially projected, including the
	// JS TOC shell (which intentionally starts hidden until headings are indexed).
	assertPage(t, nil)
	for _, feature := range features {
		t.Run(feature.key, func(t *testing.T) {
			for _, enabled := range []bool{false, true} {
				changes := map[string]any{feature.key: enabled}
				bauMeetDisplaySave(t, s, changes)
				assertPage(t, changes)
			}
		})
	}
	allOff := map[string]any{}
	for _, feature := range features {
		allOff[feature.key] = false
	}
	bauMeetDisplaySave(t, s, allOff)
	assertPage(t, allOff)
}

func TestBauMeetDisplaySettingsNavigationHTTP(t *testing.T) {
	s, h := bauMeetDisplayFixture(t)
	features := []struct{ key, class string }{
		{"show_header_search", "search-trigger"}, {"show_header_account", "header-join"},
		{"show_back_top", "back-top"}, {"show_breadcrumbs", "breadcrumbs"},
	}
	assertPage := func(t *testing.T, disabled map[string]any) {
		t.Helper()
		for _, path := range []string{"/explore/", "/posts/settings-covered"} {
			doc := bauMeetDisplayPage(t, h, path)
			for _, feature := range features {
				want := disabled[feature.key] != false
				if got := bauMeetDisplayClassCount(doc, feature.class); got != bauMeetDisplayCount(want) {
					t.Errorf("%s %s DOM count = %d, want %d", path, feature.key, got, bauMeetDisplayCount(want))
				}
			}
			dialogs := bauMeetDisplayFind(doc, func(n *html.Node) bool { return n.Data == "dialog" && bauMeetAttributes(n)["id"] == "site-search" })
			if got, want := len(dialogs), bauMeetDisplayCount(disabled["show_header_search"] != false); got != want {
				t.Errorf("%s header search dialog count = %d, want %d", path, got, want)
			}
			if bauMeetDisplayClassCount(doc, "site-header") != 1 || bauMeetDisplayClassCount(doc, "primary-nav") != 1 {
				t.Error("navigation toggle removed the header or primary menu", path)
			}
		}
	}
	assertPage(t, nil)
	for _, feature := range features {
		t.Run(feature.key, func(t *testing.T) {
			for _, enabled := range []bool{false, true} {
				changes := map[string]any{feature.key: enabled}
				bauMeetDisplaySave(t, s, changes)
				assertPage(t, changes)
			}
		})
	}
	allOff := map[string]any{}
	for _, feature := range features {
		allOff[feature.key] = false
	}
	bauMeetDisplaySave(t, s, allOff)
	assertPage(t, allOff)
}

func TestBauMeetDisplaySettingsAppearanceHTTP(t *testing.T) {
	s, h := bauMeetDisplayFixture(t)
	previousCSSURL := ""
	for _, row := range []struct {
		columns, ratio, cssRatio string
		shell, reading, font     int
		sticky, texture          bool
		accent, paper            string
	}{
		{"2", "landscape", "8 / 5", 1008, 640, 14, false, false, "#123456", "#faf8f0"},
		{"3", "square", "1 / 1", 1248, 780, 18, true, true, "#225544", "#f4f0e4"},
		{"4", "wide", "16 / 9", 1440, 960, 22, false, true, "#884422", "#f7f4ec"},
	} {
		t.Run("columns-"+row.columns, func(t *testing.T) {
			bauMeetDisplaySave(t, s, map[string]any{
				"card_columns": row.columns, "card_ratio": row.ratio, "layout_width": row.shell,
				"reading_width": row.reading, "reading_font_size": row.font,
				"header_sticky": row.sticky, "paper_texture": row.texture,
				"accent": row.accent, "paper": row.paper,
			})
			doc := bauMeetDisplayPage(t, h, "/posts/settings-covered")
			bodies := bauMeetDisplayFind(doc, func(n *html.Node) bool { return n.Data == "body" })
			if len(bodies) != 1 {
				t.Fatal("missing document body")
			}
			for _, column := range []string{"2", "3", "4"} {
				if got, want := bauMeetDisplayClass(bodies[0], "baumeet-columns-"+column), row.columns == column; got != want {
					t.Errorf("body column class %s = %t, want %t", column, got, want)
				}
			}
			for class, want := range map[string]bool{
				"baumeet-header-sticky": row.sticky, "baumeet-header-static": !row.sticky,
				"baumeet-texture": row.texture, "baumeet-plain": !row.texture,
			} {
				if got := bauMeetDisplayClass(bodies[0], class); got != want {
					t.Errorf("body class %s = %t, want %t", class, got, want)
				}
			}
			headers := bauMeetDisplayFind(doc, func(n *html.Node) bool { return bauMeetDisplayClass(n, "site-header") })
			if len(headers) != 1 || bauMeetAttributes(headers[0])["data-sticky"] != fmt.Sprint(row.sticky) {
				t.Error("header sticky hook disagrees with configured class")
			}
			links := bauMeetDisplayFind(doc, func(n *html.Node) bool {
				a := bauMeetAttributes(n)
				return n.Data == "link" && a["rel"] == "stylesheet" && strings.HasPrefix(a["href"], "/theme-settings.css?v=")
			})
			if len(links) != 1 {
				t.Fatal("page missing versioned display settings stylesheet")
			}
			cssURL := bauMeetAttributes(links[0])["href"]
			if cssURL == previousCSSURL {
				t.Error("saved appearance did not change the public CSS revision")
			}
			previousCSSURL = cssURL
			css := bauMeetGET(h, cssURL)
			if css.Code != http.StatusOK || !strings.HasPrefix(css.Header().Get("Content-Type"), "text/css") {
				t.Fatalf("public display stylesheet: %d %s", css.Code, css.Header().Get("Content-Type"))
			}
			for variable, value := range map[string]string{
				"--red": row.accent, "--paper": row.paper, "--shell-width": fmt.Sprintf("%dpx", row.shell),
				"--reading-width": fmt.Sprintf("%dpx", row.reading), "--reading-font-size": fmt.Sprintf("%dpx", row.font),
				"--card-ratio": row.cssRatio,
			} {
				if !strings.Contains(css.Body.String(), variable+":"+value+";") {
					t.Errorf("HTTP CSS missing %s:%s;", variable, value)
				}
			}
		})
	}
}

func bauMeetDisplayCount(value bool) int {
	if value {
		return 1
	}
	return 0
}
