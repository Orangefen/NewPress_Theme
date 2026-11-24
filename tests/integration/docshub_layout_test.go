package httpserver

import (
	"fmt"
	"strings"
	"testing"

	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/layout"
)

func TestDocsHubComposableHome(t *testing.T) {
	s, h, _, _, cookie, _ := newPersistentAdminTestServer(t)
	s.themes = docsHubTheme(t)
	s.config.ActiveTheme = "docshub"
	s.repository = docsHubContent(t)
	if _, err := s.repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Slug: "tagged-document", Title: "带标签的文档", ContentSource: "<p>分类测试</p>", TagNames: []string{"入门"}}); err != nil {
		t.Fatal(err)
	}
	docsHubSeedServices(t, s, 1)
	values := s.themes.SettingsSnapshot().Values
	values["use_home_layout"] = true
	for _, region := range layout.Catalog() {
		for _, block := range region.Modules {
			if block.Key == "custom" {
				continue
			}
			values["home_"+block.Key+"_visibility"] = "both"
		}
	}
	for key, value := range map[string]any{
		"home_custom_blocks": `[{"key":"custom_practice","title":"实践计划","html":"<p>自定义学习内容</p>","surface":true,"visibility":"both"}]`,
		"home_slide_1_title": "第一课", "home_slide_1_image": "/media/lesson.webp", "home_slide_1_url": "/explore/",
		"home_top_order":   "reading_guide,hero,carousel,search_banner,custom_practice,channels,categories,notice",
		"home_topic_image": "/media/topic.webp",
	} {
		values[key] = value
	}
	if _, fields, err := s.themes.SaveSettings(values); err != nil || len(fields) > 0 {
		t.Fatal(fields, err)
	}
	body := docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test/", "", nil), "home")
	for _, region := range layout.Catalog() {
		for _, block := range region.Modules {
			if block.Key == "custom" {
				continue
			}
			if !strings.Contains(body, `data-home-module="`+block.Key+`"`) {
				t.Errorf("missing home block %s", block.Key)
			}
		}
	}
	if !strings.Contains(body, `data-home-module="custom_practice"`) || !strings.Contains(body, "自定义学习内容") {
		t.Fatal("current custom block was not rendered")
	}
	if strings.Index(body, `data-home-module="reading_guide"`) > strings.Index(body, `data-home-module="hero"`) {
		t.Fatal("home order ignored")
	}
	for _, route := range []string{"/?q=组件", "/?q=missing", "/?sort=oldest&view=list"} {
		docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test"+route, "", nil), route)
	}
	admin := serveContentAPI(h, cookie, "GET", "https://example.test/admin/appearance/layout/", "", nil)
	if admin.Code != 200 {
		t.Fatal(admin.Code)
	}
	for _, key := range []string{"use_home_layout", "home_topic_title", "home_slide_1_image", "home_search_title", "home_guide_1_url"} {
		if strings.Count(admin.Body.String(), `name="`+key+`"`) != 1 {
			t.Errorf("layout field must appear once: %s", key)
		}
	}
	values["home_reading_guide_visibility"], values["home_hero_visibility"] = "mobile", "hidden"
	values["home_sidebar_width"], values["home_module_gap"] = 260, 24
	if _, fields, err := s.themes.SaveSettings(values); err != nil || len(fields) > 0 {
		t.Fatal(fields, err)
	}
	body = docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test/", "", nil), "filtered layout")
	if strings.Contains(body, `data-home-module="hero"`) || !strings.Contains(body, `docs-block-reading_guide docs-mobile-only`) {
		t.Fatal("visibility ignored")
	}
	values["use_home_layout"] = false
	if _, fields, err := s.themes.SaveSettings(values); err != nil || len(fields) > 0 {
		t.Fatal(fields, err)
	}
	body = docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test/", "", nil), "original layout")
	if strings.Contains(body, `data-home-module=`) || !strings.Contains(body, `id="tutorials"`) {
		t.Fatal("classic documentation home lost")
	}
}

func TestDocsHubDisabledServiceEntrypoints(t *testing.T) {
	s, h, _, _, cookie, p := newPersistentAdminTestServer(t)
	s.themes = docsHubTheme(t)
	s.config.ActiveTheme = "docshub"
	docsHubSeedServices(t, s, p.UserID)
	state := s.siteSettings.Snapshot()
	raw := fmt.Sprintf(`{"revision":%q,"modules":{"questions":false,"community":false,"flash":false,"feedback":false,"links":false,"series":false}}`, state.Revision)
	w := serveContentAPI(h, cookie, "PATCH", "https://example.test/api/v1/admin/modules", raw, authenticatedAPIHeaders(p))
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	body := docsHubServiceBody(t, serveContentAPI(h, nil, "GET", "https://example.test/", "", nil), "disabled home")
	for _, route := range []string{"/questions/", "/community/", "/flash/", "/feedback/", "/links/", "/series/"} {
		if strings.Contains(body, `href="`+route+`"`) {
			t.Errorf("disabled module linked: %s", route)
		}
	}
}
