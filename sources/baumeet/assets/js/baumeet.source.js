/* BauMeet: each enhancement is isolated; native destinations remain authoritative. */
import { createMotion } from './modules/shared.js';
import { initNavigation } from './modules/navigation.js';
import { initNavigationState } from './modules/navigation-state.js';
import { initSearch } from './modules/search.js';
import { initComposition } from './modules/composition.js';
import { initReadingProgress, initArticleContents } from './modules/reading.js';
import { initCommentReplies } from './modules/comments.js';
import { initReveal } from './modules/reveal.js';
import { initFeedView } from './modules/feed-view.js';
import { initModuleCommands } from './modules/module-commands.js';
import { initCarousel } from './modules/carousel.js';
import { initEngagement } from './modules/engagement.js';
import { initAccessState } from './modules/access-state.js';

const motion = createMotion(document, window);
[initNavigationState, initNavigation, initSearch, initComposition, initReadingProgress, initArticleContents, initCommentReplies, initFeedView, initModuleCommands, initCarousel, initEngagement, initAccessState, initReveal].forEach(initialize => {
  try { initialize(document, window, motion); } catch { /* An optional component cannot block another. */ }
});
