const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repository = path.resolve(__dirname, '../..');
const themeRoot = path.join(repository, 'sources/baumeet');
const read = relative => fs.readFileSync(path.join(themeRoot, relative), 'utf8');
const schema = JSON.parse(read('settings.schema.json'));
const manifest = JSON.parse(read('theme.json'));
const properties = schema.properties;

function walk(directory, extension) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(filename, extension) : filename.endsWith(extension) ? [filename] : [];
  });
}

const templates = walk(path.join(themeRoot, 'templates'), '.html').map(filename => fs.readFileSync(filename, 'utf8')).join('\n');
const cssEntry = read('assets/css/baumeet.source.css');
const cssFiles = Array.from(cssEntry.matchAll(/@import\s+['"]([^'"]+)['"]/g), match => match[1]);
const css = cssFiles.map(filename => read(path.posix.join('assets/css', filename))).join('\n');
const escapeRegex = value => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
const hasTemplateConsumer = key => new RegExp('\\.Settings\\.' + escapeRegex(key) + '\\b').test(templates);
const hasCSSVariableConsumer = variable => new RegExp('var\\(\\s*' + escapeRegex(variable) + '(?:\\s*[,)]|\\s)').test(css);
const hasClassConsumer = name => css.includes('.' + name);

const blocks = ['hero', 'notice', 'channels', 'categories', 'carousel', 'search_banner', 'feed', 'series', 'spotlight', 'community', 'welcome', 'checkin', 'recent', 'authors', 'tags', 'stats', 'subscribe'];

// These settings are interpreted by core home.go/layout before public/v1 is
// projected. The expected projection must also be used by this theme.
const coreConsumers = new Map([
  ['home_top_order', '.Home.Top'],
  ['home_main_order', '.Home.Main'],
  ['home_aside_order', '.Home.Aside'],
  ['sidebar_enabled', '.Home.HasDesktopSidebar'],
  ['home_custom_blocks', '$block.Custom'],
  ['home_feed_sort', '.Home.Sorts'],
  ['home_featured_ids', '.Featured'],
  ['home_category_count', '.Home.Categories'],
  ['home_series_count', '.Home.Series'],
  ['home_notice_url', '.Home.NoticeURL'],
  ['home_search_terms', '.Home.SearchTerms'],
]);
for (const block of blocks) coreConsumers.set('home_' + block + '_visibility', 'home-visible-{{$block.Visibility}}');
for (let index = 1; index <= 4; index += 1) {
  for (const field of ['title', 'summary', 'image', 'url']) coreConsumers.set('home_slide_' + index + '_' + field, '.Home.Slides');
}

test('BauMeet 1.3.2 declares public/v1, homepage composition and complete page mappings', () => {
  assert.equal(manifest.version, '1.3.2');
  assert.equal(manifest.view, 'public/v1');
  assert.deepEqual(manifest.capabilities, ['home-layout/v1']);
  for (const key of ['community', 'circles', 'links', 'feedback', 'account', 'account-access']) {
    assert.equal(manifest.templates[key], key + '.html');
    assert.ok(fs.existsSync(path.join(themeRoot, 'templates', manifest.templates[key])));
  }
  const packageJSON = JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8'));
  assert.match(packageJSON.scripts['package:baumeet'], /packages\/themes\/baumeet-1\.3\.2\.zip$/);
  assert.ok(read('templates/base.html').includes('{{.ThemeClass}}'));
  assert.match(read('templates/base.html'), /\.ThemeCSSURL/);
});

test('BauMeet settings use the supported primitive schema and valid defaults', () => {
  assert.equal(schema.type, 'object');
  assert.equal(schema.additionalProperties, false);
  assert.equal(Object.keys(properties).length, 107);
  assert.ok(Object.keys(properties).length <= 200);
  const allowed = new Set(['type', 'title', 'description', 'default', 'enum', 'oneOf', 'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum', 'x-newpress']);
  const groups = new Set(schema['x-newpress'].groups.map(group => group.id));
  const controls = new Set(['text', 'textarea', 'color', 'toggle', 'range', 'segmented', 'radio-card', 'select', 'number', 'image']);
  for (const [key, property] of Object.entries(properties)) {
    for (const keyword of Object.keys(property)) assert.ok(allowed.has(keyword), key + ': unsupported keyword ' + keyword);
    assert.ok(['string', 'boolean', 'integer', 'number'].includes(property.type), key);
    assert.ok(Object.hasOwn(property, 'default'), key + ': missing default');
    assert.ok(property.title.trim(), key + ': missing title');
    assert.ok(groups.has(property['x-newpress'].group), key + ': unknown group');
    if (property['x-newpress'].control) assert.ok(controls.has(property['x-newpress'].control), key + ': unsupported control');
    const value = property.default;
    if (property.type === 'string') {
      assert.equal(typeof value, 'string', key);
      if (property.minLength !== undefined) assert.ok(Array.from(value).length >= property.minLength, key);
      if (property.maxLength !== undefined) assert.ok(Array.from(value).length <= property.maxLength, key);
      if (property.pattern) assert.ok(new RegExp(property.pattern).test(value), key + ': invalid default pattern');
      const choices = property.enum || property.oneOf?.map(choice => choice.const);
      if (choices) assert.ok(choices.includes(value), key + ': default outside choices');
    } else if (property.type === 'boolean') {
      assert.equal(typeof value, 'boolean', key);
    } else {
      assert.equal(typeof value, 'number', key);
      if (property.type === 'integer') assert.ok(Number.isInteger(value), key);
      if (property.minimum !== undefined) assert.ok(value >= property.minimum, key);
      if (property.maximum !== undefined) assert.ok(value <= property.maximum, key);
    }
    if (property.format) assert.ok(property.format === 'uri-reference' || (key === 'home_custom_blocks' && property.format === 'home-html-blocks'), key + ': unsupported format');
  }
  assert.equal(properties.home_custom_blocks.format, 'home-html-blocks');
  assert.equal(properties.home_custom_blocks.maxLength, 65536);
});

test('BauMeet renders the configured site branding and description', () => {
  assert.match(templates, /\.Site\.Title/);
  assert.match(templates, /\.Site\.IconURL/);
  assert.match(read('templates/home.html'), /\.Site\.Description[\s\S]*\.Site\.Tagline/);
});

test('BauMeet exposes no setting without a theme consumer or documented core projection', () => {
  const unused = [];
  for (const [key, property] of Object.entries(properties)) {
    const ui = property['x-newpress'];
    const direct = hasTemplateConsumer(key);
    const variable = ui.css_variable && hasCSSVariableConsumer(ui.css_variable);
    const classes = [ui.class_prefix, ui.class_when_true, ui.class_when_false].some(value => value && hasClassConsumer(value));
    const projection = coreConsumers.get(key);
    if (projection) assert.ok(templates.includes(projection), key + ': core projection is not rendered');
    if (!direct && !variable && !classes && !projection) unused.push(key);
  }
  assert.deepEqual(unused, []);
});

test('BauMeet dispatches all 17 homepage blocks and current custom instances', () => {
  const source = read('templates/partials/home-blocks.html');
  const dispatched = new Set(Array.from(source.matchAll(/eq \$block\.Key "([a-z_]+)"/g), match => match[1]));
  assert.match(source, /\{\{if \$block\.Custom\}\}/);
  assert.deepEqual([...dispatched].sort(), [...blocks].sort());
  const ordered = ['home_top_order', 'home_main_order', 'home_aside_order'].flatMap(key => properties[key].default.split(','));
  assert.equal(new Set(ordered).size, blocks.length);
  assert.deepEqual([...ordered].sort(), [...blocks].sort());
  const visibility = Object.keys(properties).filter(key => /^home_.*_visibility$/.test(key));
  assert.equal(visibility.length, blocks.length);
  for (const block of blocks) {
    const property = properties['home_' + block + '_visibility'];
    assert.deepEqual(property.enum || property.oneOf.map(choice => choice.const), ['both', 'desktop', 'mobile', 'hidden']);
    assert.equal(property.default, ['hero', 'feed'].includes(block) ? 'both' : 'hidden', block);
  }
  for (const region of ['top', 'main', 'aside']) {
    assert.ok(read('templates/home.html').includes('data-home-region="' + region + '"'));
    const pattern = new RegExp(properties['home_' + region + '_order'].pattern);
    for (const value of ['custom_one', 'hero,custom_one', 'custom_one,custom_two']) assert.ok(pattern.test(value), region + ': rejects current instance ' + value);
    for (const value of ['custom', 'hero,custom', 'custom_']) assert.equal(pattern.test(value), false, region + ': accepts retired custom slot ' + value);
  }
  assert.ok(css.includes('.home-visible-desktop'));
  assert.ok(css.includes('.home-visible-mobile'));
  assert.equal(properties.sidebar_enabled.default, true);
});

test('BauMeet settings CSS mappings are consumed by bundled styles', () => {
  assert.ok(cssFiles.length > 0);
  for (const [key, property] of Object.entries(properties)) {
    const ui = property['x-newpress'];
    if (ui.css_variable) assert.ok(hasCSSVariableConsumer(ui.css_variable), key + ': unused CSS variable');
    if (ui.css_map) {
      const choices = property.enum || property.oneOf.map(choice => choice.const);
      assert.deepEqual(Object.keys(ui.css_map).sort(), [...choices].sort(), key + ': incomplete mapping');
      for (const value of Object.values(ui.css_map)) assert.doesNotMatch(value, /[{};<>\\"']/);
    }
    if (ui.class_prefix) {
      for (const choice of property.enum || property.oneOf.map(value => value.const)) {
        // Three columns is the original base grid; the two alternatives override it.
        if (key === 'card_columns' && choice === property.default) {
          assert.match(css, /\.post-grid\{[^}]*grid-template-columns:repeat\(3,/);
        } else assert.ok(hasClassConsumer(ui.class_prefix + choice), key + ': unused class ' + choice);
      }
    }
    if (ui.class_when_true) {
      // Paper texture is the original body background; its false class disables it.
      if (key === 'paper_texture') assert.match(css, /body::before\{[^}]*background-image:/);
      else assert.ok(hasClassConsumer(ui.class_when_true), key + ': unused true class');
    }
    if (ui.class_when_false) assert.ok(hasClassConsumer(ui.class_when_false), key + ': unused false class');
  }
});

test('BauMeet URL controls accept local roots and reject external or unsafe destinations', () => {
  for (const [key, property] of Object.entries(properties)) {
    if (property.format !== 'uri-reference') continue;
    const pattern = new RegExp(property.pattern);
    for (const value of ['/', '/explore/', '/media/cover.webp', '/?q=design']) assert.ok(pattern.test(value), key + ': rejects ' + value);
    for (const value of ['//example.com/path', 'https://example.com/path', 'javascript:alert(1)', 'data:text/html,x', '/bad path', '/bad\\path']) assert.equal(pattern.test(value), false, key + ': accepts ' + value);
    assert.equal(pattern.test(''), key !== 'hero_action_url', key + ': optional value');
    assert.equal(pattern.test('#journal'), key === 'hero_action_url', key + ': fragment policy');
  }
});

// Evaluate the ordinary tag/class/attribute selectors used by these layout
// rules, including media limits, specificity, importance and source order.
// Unsupported stateful selectors do not match: these checks run without JS,
// hover or :has support and must catch a later broad display/visibility rule.
function layoutRules(source, media = []) {
  source = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  for (let offset = 0; offset < source.length;) {
    const open = source.indexOf('{', offset);
    if (open < 0) break;
    const selector = source.slice(offset, open).trim();
    let close = open + 1, depth = 1;
    for (; close < source.length && depth; close++) {
      if (source[close] === '{') depth++;
      if (source[close] === '}') depth--;
    }
    assert.equal(depth, 0, 'unbalanced stylesheet block');
    const body = source.slice(open + 1, close - 1);
    if (selector.startsWith('@media')) rules.push(...layoutRules(body, [...media, selector.slice(6)]));
    else if (!selector.startsWith('@')) {
      const declarations = Object.fromEntries([...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].map(match => [match[1], match[2].trim()]));
      const selectors = selector.split(/,(?![^()]*\))/).flatMap(item => {
        const group = item.match(/:is\(([^()]+)\)/);
        return group ? group[1].split(',').map(choice => item.replace(group[0], choice.trim()).trim()) : [item.trim()];
      });
      rules.push({ selectors, declarations, media });
    }
    offset = close;
  }
  return rules;
}

function layoutElement(tag, classes = [], parent = null, attributes = {}) {
  return { tag, classes, parent, attributes };
}

function layoutSelectorMatches(selector, element) {
  const compoundMatches = (compound, node) => {
    const tokens = compound.match(/^[a-z][\w-]*|\.[\w-]+|#[\w-]+|\[[\w-]+(?:=(?:"[^"]*"|'[^']*'|[^\]]+))?\]/gi) || [];
    if (tokens.join('') !== compound) return false;
    return tokens.every(token => {
      if (token[0] === '.') return node.classes.includes(token.slice(1));
      if (token[0] === '#') return node.attributes.id === token.slice(1);
      if (token[0] !== '[') return node.tag === token.toLowerCase();
      const [, name, value] = token.match(/^\[([\w-]+)(?:=(.*))?\]$/);
      return Object.hasOwn(node.attributes, name) && (value === undefined || node.attributes[name] === value.replace(/^['"]|['"]$/g, ''));
    });
  };
  const parts = selector.split(/\s+/);
  if (!compoundMatches(parts.pop(), element)) return false;
  let ancestor = element.parent;
  while (parts.length) {
    const compound = parts.pop();
    while (ancestor && !compoundMatches(compound, ancestor)) ancestor = ancestor.parent;
    if (!ancestor) return false;
    ancestor = ancestor.parent;
  }
  return true;
}

function layoutValue(rules, element, property, width, fallback = '') {
  let winner = [-1, -1], value = fallback;
  for (const rule of rules) {
    if (!Object.hasOwn(rule.declarations, property)) continue;
    const applies = rule.media.every(query => {
      let valid = true;
      const rest = query.replace(/\(\s*(min|max)-width\s*:\s*(\d+)px\s*\)/g, (_, limit, pixels) => {
        valid &&= limit === 'min' ? width >= Number(pixels) : width <= Number(pixels);
        return '';
      }).replace(/\band\b|\bscreen\b|\ball\b/g, '').trim();
      return valid && !rest;
    });
    if (!applies) continue;
    for (const selector of rule.selectors) {
      if (!layoutSelectorMatches(selector, element)) continue;
      const raw = rule.declarations[property], important = /!important\s*$/.test(raw) ? 1 : 0;
      const specificity = (selector.match(/#[\w-]+/g) || []).length * 10000 + (selector.match(/\.[\w-]+|\[/g) || []).length * 100 + (selector.match(/(?:^|\s)[a-z][\w-]*/gi) || []).length;
      if (important > winner[0] || important === winner[0] && specificity >= winner[1]) {
        winner = [important, specificity];
        value = raw.replace(/\s*!important\s*$/, '');
      }
    }
  }
  return value;
}

test('BauMeet search video visibility never hides its banner, poster or search form', () => {
  const source = read('templates/partials/home-blocks.html');
  assert.match(source, /<div class="home-search-banner home-search-\{\{\.Settings\.home_search_background\}\}"/);
  assert.match(source, /<video class="home-search-background home-search-video"/);
  const rules = layoutRules(css);
  const banner = layoutElement('div', ['home-search-banner', 'home-search-video']);
  const poster = layoutElement('img', ['home-search-background'], banner);
  const video = layoutElement('video', ['home-search-background', 'home-search-video'], banner);
  const form = layoutElement('div', ['home-search-content'], banner);
  for (const width of [375, 760, 900, 1060, 1440]) {
    for (const node of [banner, poster, form]) assert.equal(layoutValue(rules, node, 'visibility', width, 'visible'), 'visible', node.tag + ' at ' + width);
    assert.equal(layoutValue(rules, video, 'visibility', width, 'visible'), 'hidden', 'unstarted video at ' + width);
    video.attributes['data-playing'] = 'true';
    assert.equal(layoutValue(rules, video, 'visibility', width, 'visible'), 'visible', 'playing video at ' + width);
    delete video.attributes['data-playing'];
  }
});

test('BauMeet device-only regions stay collapsed across sidebar grid breakpoints without :has', () => {
  const source = read('templates/home.html');
  for (const region of ['top', 'main', 'aside']) {
    assert.ok(source.includes('if not $' + region + 'Mobile}} home-region-desktop-only'), region + ': missing desktop-only region projection');
    assert.ok(source.includes('if not $' + region + 'Desktop}} home-region-mobile-only'), region + ': missing mobile-only region projection');
  }
  const stylesheet = read('assets/css/modules/home-layout.css');
  assert.doesNotMatch(stylesheet, /:has\s*\(/);
  const rules = layoutRules(css);
  const regions = layoutElement('div', ['home-regions']);
  for (const width of [320, 760, 761, 900, 1059, 1060, 1440]) {
    for (const region of ['top', 'layout', 'main', 'aside']) {
      const parent = region === 'main' || region === 'aside' ? layoutElement('div', ['home-layout'], regions) : regions;
      for (const device of ['mobile', 'desktop', 'both']) {
        const node = layoutElement(region === 'aside' ? 'aside' : 'div', ['home-' + region, ...(device === 'both' ? [] : ['home-region-' + device + '-only'])], parent);
        const hidden = device === 'mobile' ? width > 760 : device === 'desktop' && width <= 760;
        assert.equal(layoutValue(rules, node, 'display', width) === 'none', hidden, region + '/' + device + ' at ' + width);
        if (region === 'aside' && !hidden && width >= 761 && width <= 1059) {
          assert.equal(layoutValue(rules, node, 'display', width), 'grid', 'visible tablet aside remains a grid');
        }
      }
    }
  }
});

test('BauMeet anchors use one root padding offset and no additional heading margin', () => {
  assert.match(read('templates/base.html'), /<html\b[^>]*data-sticky-header="\{\{\.Settings\.header_sticky\}\}"/);
  const rules = layoutRules(css);
  const paddings = rules.filter(rule => Object.hasOwn(rule.declarations, 'scroll-padding-top'));
  assert.equal(paddings.length, 1, 'multiple padding declarations can disagree at responsive widths');
  assert.deepEqual(paddings[0].selectors, ['html']);
  assert.equal(paddings[0].declarations['scroll-padding-top'], 'var(--anchor-offset,32px)');
  for (const width of [375, 760, 900, 901, 1060, 1440]) {
    for (const sticky of [false, true]) {
      const html = layoutElement('html', [], null, { 'data-sticky-header': String(sticky) });
      assert.equal(layoutValue(rules, html, '--anchor-offset', width), sticky ? width <= 900 ? '96px' : '112px' : '', 'root offset at ' + width + ', sticky=' + sticky);
      const content = layoutElement('div', ['prose', 'reading-content'], html);
      for (const level of ['h2', 'h3', 'h4']) {
        assert.equal(layoutValue(rules, layoutElement(level, [], content), 'scroll-margin-top', width), '0', level + ' must not double the root scroll offset');
      }
    }
  }
});
