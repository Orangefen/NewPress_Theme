package httpserver

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"golang.org/x/net/html"
	"newpress.local/newpress/internal/config"
	"newpress.local/newpress/internal/content"
	"newpress.local/newpress/internal/plugin"
	"newpress.local/newpress/internal/site"
)

// This is the shared account client contract, not a second implementation of
// the account API. Order matters because later modules consume earlier ones.
var bauMeetAccountScripts = []string{
	"/core-assets/js/chunnel-scroll.js",
	"/core-assets/js/chunnel-time.js",
	"/core-assets/js/chunnel.js",
	"/core-assets/js/chunnel-emoji.js",
	"/core-assets/js/newpress-client.js",
	"/core-assets/js/chunnel-interactions.js",
	"/core-assets/js/chunnel-engagement.js",
	"/core-assets/js/chunnel-account-nav.js",
	"/core-assets/js/chunnel-notifications.js",
	"/core-assets/js/chunnel-currency-shared.js",
	"/core-assets/js/chunnel-wallet.js",
	"/core-assets/js/chunnel-progression-shared.js",
	"/core-assets/js/chunnel-progression-badges.js",
	"/core-assets/js/chunnel-progression.js",
	"/core-assets/js/chunnel-account.js",
	"/core-assets/js/chunnel-account-import.js",
}

func bauMeetAccountWithAttribute(root *html.Node, attribute, value string) []*html.Node {
	return bauMeetDisplayFind(root, func(node *html.Node) bool {
		actual, found := bauMeetAttributes(node)[attribute]
		return found && (value == "" || actual == value)
	})
}

func bauMeetAccountSingletons(t *testing.T, root *html.Node, attributes ...string) {
	t.Helper()
	for _, attribute := range attributes {
		if got := len(bauMeetAccountWithAttribute(root, attribute, "")); got != 1 {
			t.Errorf("account client hook %s: got %d, want one", attribute, got)
		}
	}
}

func TestBauMeetAccountUsesThemeAndSharedClient(t *testing.T) {
	_, _, identity, repository, _, owner := newPersistentAdminTestServer(t)
	reader, readerCookie, _ := createAndLoginTestUser(t, identity, owner, "bau-account-reader", "bau-account-reader@example.test", "账户读者", "subscriber")
	author, authorCookie, _ := createAndLoginTestUser(t, identity, owner, "bau-account-author", "bau-account-author@example.test", "账户作者", "author")
	m := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()), identity)
	h := s.routes()
	resources := map[string]bool{}
	for _, session := range []struct {
		name, displayName, email string
		id                       int64
		cookie                   *http.Cookie
		canWrite                 bool
		headerHidden             bool
	}{
		{name: "guest"},
		{name: "subscriber", displayName: reader.DisplayName, email: reader.Email, id: reader.ID, cookie: readerCookie},
		{name: "subscriber-hidden-header", displayName: reader.DisplayName, email: reader.Email, id: reader.ID, cookie: readerCookie, headerHidden: true},
		{name: "author", displayName: author.DisplayName, email: author.Email, id: author.ID, cookie: authorCookie, canWrite: true},
	} {
		t.Run(session.name, func(t *testing.T) {
			bauMeetDisplaySave(t, s, map[string]any{"show_header_account": !session.headerHidden, "animate": !session.headerHidden})
			response := serveContentAPI(h, session.cookie, http.MethodGet, "https://example.test/account/?view=profile", "", nil)
			body := response.Body.String()
			if response.Code != http.StatusOK || !strings.Contains(body, `data-theme="baumeet"`) || !strings.Contains(body, "kind-account") {
				t.Fatalf("account did not render with BauMeet: status=%d body=%.1000s", response.Code, body)
			}
			if response.Header().Get("Cache-Control") != "no-store" || response.Header().Get("X-Robots-Tag") != "noindex, nofollow, noarchive" || !strings.Contains(response.Header().Get("Vary"), "Cookie") {
				t.Errorf("account lost private response headers: %v", response.Header())
			}
			if strings.Contains(body, `rel="canonical"`) || strings.Contains(body, `property="og:url"`) || strings.Contains(body, "#ZgotmplZ") || strings.Contains(body, "<no value>") {
				t.Fatal("account published a canonical URL or unresolved template value")
			}
			doc := bauMeetDocument(t, body)
			if session.headerHidden && !strings.Contains(body, "theme-force-reduced-motion") {
				t.Error("account core animations ignored the theme motion setting")
			}
			if len(bauMeetAccountWithAttribute(doc, "style", "")) > 0 {
				t.Error("account template introduced an inline style blocked by the program CSP")
			}
			rooms := bauMeetAccountWithAttribute(doc, "data-account-room", "")
			if len(rooms) != 1 {
				t.Fatalf("account room count=%d, want one", len(rooms))
			}
			room := bauMeetAttributes(rooms[0])
			if room["data-account-user"] != fmt.Sprint(session.id) || room["data-account-can-write"] != fmt.Sprint(session.canWrite) {
				t.Errorf("account identity/capability projection=%v", room)
			}
			// The shared interaction client initializes on guest pages too. Its
			// selectors must resolve once even while the visible guest CTA differs.
			bauMeetAccountSingletons(t, doc, "data-account-menu", "data-account-name", "data-account-avatar", "data-account-admin", "data-account-publish", "data-menu-unread", "data-social-login", "data-interaction-status", "data-emoji-popover", "data-emoji-grid")
			ids := map[string]bool{}
			bauMeetWalk(doc, func(node *html.Node) {
				if node.Type != html.ElementNode {
					return
				}
				attributes := bauMeetAttributes(node)
				if id := attributes["id"]; id != "" {
					if ids[id] {
						t.Errorf("duplicate account element ID %q", id)
					}
					ids[id] = true
				}
				if node.Data == "link" && attributes["rel"] == "stylesheet" && strings.HasPrefix(attributes["href"], "/theme-assets/baumeet/") {
					resources[attributes["href"]] = true
				}
			})
			for _, id := range []string{"notification-drawer", "message-drawer", "account-login-modal", "account-register-modal", "interaction-info", "saved-drawer", "interaction-confirm"} {
				if !ids[id] {
					t.Errorf("account interaction container %q missing", id)
				}
			}
			previous := -1
			for _, script := range bauMeetAccountScripts {
				nodes := bauMeetAccountWithAttribute(doc, "src", script)
				if len(nodes) != 1 || nodes[0].Data != "script" {
					t.Errorf("account dependency %s count=%d, want one script", script, len(nodes))
					continue
				}
				if _, deferred := bauMeetAttributes(nodes[0])["defer"]; !deferred {
					t.Errorf("account dependency %s is not deferred", script)
				}
				position := strings.Index(body, `src="`+script+`"`)
				if position <= previous {
					t.Errorf("account dependency order changed at %s", script)
				}
				previous = position
				resources[script] = true
			}
			if session.id == 0 {
				if !strings.Contains(body, `href="/account/access/"`) || len(bauMeetAccountWithAttribute(doc, "data-profile-form", "")) != 0 || len(bauMeetAccountWithAttribute(doc, "data-library-list", "")) != 0 {
					t.Error("guest account should offer access without an authenticated library or editable profile")
				}
				return
			}
			if !strings.Contains(body, session.displayName) || strings.Contains(body, session.email) {
				t.Error("account identity is missing or private email leaked into public markup")
			}
			visibleLogout := false
			for _, button := range bauMeetAccountWithAttribute(doc, "data-account-logout", "") {
				hidden := false
				for node := button; node != nil; node = node.Parent {
					if _, found := bauMeetAttributes(node)["hidden"]; found {
						hidden = true
					}
				}
				visibleLogout = visibleLogout || !hidden
			}
			if !visibleLogout {
				t.Error("logout must remain reachable when the header account control is hidden")
			}
			bauMeetAccountSingletons(t, doc, "data-profile-heading", "data-profile-monogram", "data-profile-bio", "data-profile-form", "data-avatar-form", "data-account-import", "data-library-list", "data-library-status", "data-library-search", "data-library-pagination", "data-account-nav-toggle", "data-collection-dialog", "data-collection-form", "data-notification-settings", "data-notification-settings-form", "data-currency-wallet", "data-wallet-transfer", "data-wallet-confirm", "data-progression-panel", "data-progression-dialog")
			for _, tab := range []string{"bookmark", "posts", "like", "feed", "follow", "notifications", "wallet", "progression", "profile", "import"} {
				if got := len(bauMeetAccountWithAttribute(doc, "data-library-tab", tab)); got != 1 {
					t.Errorf("account tab %s: got %d, want one", tab, got)
				}
			}
			if got := bauMeetAccountWithAttribute(doc, "data-progression-panel", ""); len(got) == 1 && bauMeetAttributes(got[0])["data-user-id"] != fmt.Sprint(session.id) {
				t.Error("progression panel is not scoped to the authenticated account")
			}
			visiblePublish := 0
			for _, link := range bauMeetAccountWithAttribute(doc, "href", "/admin/content/new/") {
				hidden := false
				for node := link; node != nil; node = node.Parent {
					if _, found := bauMeetAttributes(node)["hidden"]; found {
						hidden = true
					}
				}
				if !hidden {
					visiblePublish++
				}
			}
			if (visiblePublish > 0) != session.canWrite {
				t.Errorf("visible publishing entries=%d, canWrite=%t", visiblePublish, session.canWrite)
			}
		})
	}
	accountCSS := false
	for asset := range resources {
		response := bauMeetGET(h, asset)
		if response.Code != http.StatusOK || response.Body.Len() == 0 {
			t.Errorf("account resource %s: status=%d bytes=%d", asset, response.Code, response.Body.Len())
		}
		if strings.HasPrefix(asset, "/theme-assets/") && !strings.Contains(response.Header().Get("Cache-Control"), "immutable") {
			t.Errorf("account theme resource %s lost versioned caching", asset)
		}
		parsed, err := url.Parse(asset)
		if err == nil && strings.HasSuffix(parsed.Path, "/css/account.css") {
			accountCSS = true
		}
	}
	if !accountCSS {
		t.Error("account page did not load its BauMeet account stylesheet")
	}
}

func TestBauMeetAccountAccessUsesThemeAndSharedRegistration(t *testing.T) {
	_, _, identity, repository, _, _ := newPersistentAdminTestServer(t)
	m := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, m, plugin.NewManager(t.TempDir()), identity)
	h := s.routes()

	for _, scenario := range []struct {
		name           string
		codeLogin      bool
		motionDisabled bool
	}{
		{name: "code-login-enabled", codeLogin: true},
		{name: "code-login-disabled", motionDisabled: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			enabled := scenario.codeLogin
			policy := site.DefaultRegistrationPolicy()
			policy.CodeLoginEnabled = enabled
			setEnhancedRegistration(t, s, "open", policy)
			bauMeetDisplaySave(t, s, map[string]any{"animate": !scenario.motionDisabled})

			response := serveContentAPI(h, nil, http.MethodGet, "https://example.test/account/access/", "", nil)
			body := response.Body.String()
			if response.Code != http.StatusOK || !strings.Contains(body, `data-theme="baumeet"`) || !strings.Contains(body, "kind-account-access") {
				t.Fatalf("access page did not render with BauMeet: status=%d body=%.1000s", response.Code, body)
			}
			if response.Header().Get("Cache-Control") != "no-store" || response.Header().Get("X-Robots-Tag") != "noindex, nofollow, noarchive" || response.Header().Get("Referrer-Policy") != "no-referrer" {
				t.Errorf("access page lost private response headers: %v", response.Header())
			}
			if strings.Contains(body, `rel="canonical"`) || strings.Contains(body, `property="og:url"`) || strings.Contains(body, "#ZgotmplZ") || strings.Contains(body, "<no value>") {
				t.Fatal("access page published a canonical URL or unresolved template value")
			}
			doc := bauMeetDocument(t, body)
			bauMeetAccountSingletons(t, doc, "data-account-access", "data-access-register", "data-access-request", "data-access-complete", "data-access-switch", "data-access-heading", "data-access-intro", "data-access-recovery-unavailable", "data-access-result", "data-access-retry", "data-access-success", "data-social-login", "data-registration-loading")
			if got := len(bauMeetAccountWithAttribute(doc, "data-account-login", "")); got != 2 {
				t.Errorf("account access should provide header and form login actions, got %d", got)
			}
			if got := len(bauMeetAccountWithAttribute(doc, "data-access-flow", "login")); (got == 1) != scenario.codeLogin {
				t.Errorf("page code-login action count=%d, enabled=%t", got, scenario.codeLogin)
			}
			if got := len(bauMeetAccountWithAttribute(doc, "data-account-register", "login")); (got == 1) != scenario.codeLogin {
				t.Errorf("modal code-login action count=%d, enabled=%t", got, scenario.codeLogin)
			}
			for _, flow := range []string{"register", "recover"} {
				if got := len(bauMeetAccountWithAttribute(doc, "data-access-flow", flow)); got != 1 {
					t.Errorf("access flow %s count=%d, want one", flow, got)
				}
			}
			for _, id := range []string{"account-login-modal", "account-register-modal", "interaction-info", "notification-drawer", "message-drawer"} {
				if got := len(bauMeetAccountWithAttribute(doc, "id", id)); got != 1 {
					t.Errorf("account access interaction container %q count=%d, want one", id, got)
				}
			}
			for _, attribute := range []struct{ name, value string }{
				{"data-registration-field", "display_name"}, {"data-registration-field", "username"},
				{"data-registration-field", "email"}, {"data-registration-field", "phone"},
				{"data-registration-field", "password"}, {"data-registration-field", "invitation_code"},
				{"data-registration-field", "registration_code"}, {"data-contact-code", "email"}, {"data-contact-code", "phone"},
			} {
				if got := len(bauMeetAccountWithAttribute(doc, attribute.name, attribute.value)); got != 1 {
					t.Errorf("registration field %s=%q count=%d, want one", attribute.name, attribute.value, got)
				}
			}
			if scenario.motionDisabled != strings.Contains(body, "theme-force-reduced-motion") {
				t.Errorf("access page ignored the animate setting: disabled=%t", scenario.motionDisabled)
			}

			resources := map[string]bool{}
			bauMeetWalk(doc, func(node *html.Node) {
				if node.Type != html.ElementNode {
					return
				}
				attributes := bauMeetAttributes(node)
				if node.Data == "link" && attributes["rel"] == "stylesheet" && strings.HasPrefix(attributes["href"], "/theme-assets/baumeet/") {
					resources[attributes["href"]] = true
				}
			})
			if len(resources) == 0 {
				t.Fatal("access page did not load BauMeet styles")
			}
			for asset := range resources {
				resource := bauMeetGET(h, asset)
				if resource.Code != http.StatusOK || resource.Body.Len() == 0 || !strings.Contains(resource.Header().Get("Cache-Control"), "immutable") {
					t.Errorf("access stylesheet %s: status=%d cache=%q bytes=%d", asset, resource.Code, resource.Header().Get("Cache-Control"), resource.Body.Len())
				}
			}
			for _, script := range []string{"chunnel-interactions.js", "chunnel-registration.js"} {
				asset := "/core-assets/js/" + script
				if got := len(bauMeetAccountWithAttribute(doc, "src", asset)); got != 1 {
					t.Errorf("access client script %s count=%d, want one", asset, got)
				}
				if resource := bauMeetGET(h, asset); resource.Code != http.StatusOK || resource.Body.Len() == 0 {
					t.Errorf("access client resource %s: status=%d bytes=%d", asset, resource.Code, resource.Body.Len())
				}
			}
			if strings.Contains(body, "/core-assets/css/chunnel-access.css") {
				t.Error("access page loaded Chunnel's registration stylesheet")
			}
		})
	}
}

func TestBauMeetContentActionsConnectToAccountLibrary(t *testing.T) {
	_, _, identity, repository, _, owner := newPersistentAdminTestServer(t)
	_, cookie, reader := createAndLoginTestUser(t, identity, owner, "bau-actions-reader", "actions@example.test", "互动读者", "subscriber")
	post, err := repository.Create(t.Context(), content.PostInput{Type: content.TypePost, Status: content.StatusPublish, Slug: "bau-account-actions", Title: "个人中心互动文章", AuthorID: owner.UserID, AuthorName: owner.Label(), ContentSource: "<p>互动测试</p>"})
	if err != nil {
		t.Fatal(err)
	}
	manager := bauMeetFixtureTheme(t)
	s := New(config.Config{SiteTitle: "BauMeet", PublicURL: "https://example.test", ActiveTheme: "baumeet"}, repository, manager, plugin.NewManager(t.TempDir()), identity)
	h := s.routes()
	for _, entry := range []struct {
		path    string
		actions []string
	}{
		{"/posts/" + post.Slug, []string{"bookmark", "like", "follow"}},
		{fmt.Sprintf("/authors/%d/", owner.UserID), []string{"follow"}},
	} {
		response := serveContentAPI(h, cookie, "GET", "https://example.test"+entry.path, "", nil)
		if response.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", entry.path, response.Code, response.Body.String())
		}
		doc := bauMeetDocument(t, response.Body.String())
		for _, action := range entry.actions {
			nodes := bauMeetAccountWithAttribute(doc, "data-engagement-action", action)
			expected := post.ID
			if action == "follow" {
				expected = owner.UserID
			}
			if len(nodes) != 1 || bauMeetAttributes(nodes[0])["data-target-id"] != fmt.Sprint(expected) {
				t.Fatalf("%s %s target missing", entry.path, action)
			}
		}
		bauMeetAccountSingletons(t, doc, "data-engagement-status", "data-engagement-login")
		if len(bauMeetAccountWithAttribute(doc, "src", "/core-assets/js/newpress-client.js")) != 1 {
			t.Fatal("content client missing or duplicated")
		}
		if len(bauMeetAccountWithAttribute(doc, "src", "/core-assets/js/chunnel-account.js")) != 0 {
			t.Fatal("content page loaded account-room runtime")
		}
	}
	headers := authenticatedAPIHeaders(reader)
	for _, action := range []string{"bookmark", "like", "follow"} {
		target := post.ID
		if action == "follow" {
			target = owner.UserID
		}
		payload := fmt.Sprintf(`{"kind":%q,"target_id":%d,"active":true,"collection":""}`, action, target)
		response := serveContentAPI(h, cookie, "POST", "https://example.test/api/v1/social/engagement", payload, headers)
		if response.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", action, response.Code, response.Body.String())
		}
	}
	for _, kind := range []string{"bookmark", "like", "feed"} {
		response := serveContentAPI(h, cookie, "GET", "https://example.test/api/v1/social/library?kind="+kind, "", nil)
		if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), post.Title) {
			t.Fatalf("%s did not reach account library: %d %s", kind, response.Code, response.Body.String())
		}
	}
}
