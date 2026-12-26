export const HOST_CONTEXT_CHANGED_METHOD = "ui/notifications/host-context-changed";
export const OPEN_LINK_METHOD = "ui/open-link";
export const SIZE_CHANGED_METHOD = "ui/notifications/size-changed";
// Custom bridge forwards app shortcuts because focused frames otherwise capture them.
export const SHORTCUTS_METHOD = "t3/notifications/shortcuts";
export const KEY_DOWN_METHOD = "t3/notifications/keydown";
export const OPEN_IMAGE_METHOD = "t3/notifications/open-image";

export const THEME_FRAGMENT_KEY = "t3-theme";

export const CONTAIN_SCROLL_FRAGMENT_KEY = "t3-contain-scroll";

/** The reader saw this page before, so it opens as it is instead of playing in again. */
export const SEEN_FRAGMENT_KEY = "t3-seen";

export const INERT_LINKS_FRAGMENT_KEY = "t3-inert-links";

export const FILE_PREVIEW_SCROLL_METHOD = "t3/notifications/file-preview-scroll";
export const FILE_PREVIEW_RESTORE_SCROLL_METHOD = "t3/file-preview/restore-scroll";
export const FILE_PREVIEW_SCROLL_RESTORED_METHOD = "t3/notifications/file-preview-scroll-restored";
export const SELECTION_METHOD = "t3/notifications/selection";
/** A UI kit page reports its answers, and asks for saved ones with `ready`. */
export const UI_STATE_METHOD = "t3/notifications/ui-state";
/** The reader pressed something that sends a message to the thread. */
export const UI_SEND_METHOD = "t3/ui/send";
/** The reader restyled a UI kit page, a choice the host keeps for every such page. */
export const UI_STYLE_METHOD = "t3/notifications/ui-style";
export const UI_STYLE_FRAGMENT_KEY = "t3-ui-style";
/** The host tells a UI kit page what it may do, and restores its answers. */
export const UI_HOST_METHOD = "t3/ui/host";
