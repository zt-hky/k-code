import {
  HTML_RENDER_CITE_HEIGHT,
  htmlRenderCitation,
  htmlRenderCiteTop,
} from "@t3tools/client-runtime/html-render-citation";
import {
  formStateFromUserInputDrafts,
  userInputDraftsFromForm,
} from "@t3tools/client-runtime/state/pending-user-input";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { readUiPageState, saveUiPageState } from "@t3tools/client-runtime/state/ui-page-state";
import { insertComposerCitation, useComposerQuoteLocked } from "./Composer.tsx";
import { ASSISTANT_CITATION_MAX_TEXT_LENGTH } from "@t3tools/contracts/assistantCitations";
import type { AssetResource } from "@t3tools/contracts/assets";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  formatHtmlRenderUiStyle,
  HTML_RENDER_NATIVE_SELECTION_SCRIPT,
  parseHtmlRenderUiStyle,
  readHtmlRenderSelection,
  readHtmlRenderUiMessage,
  readHtmlRenderUiState,
  readHtmlRenderUiStyle,
  htmlRenderFileName,
  htmlRenderFrameHeight,
  htmlRenderHeightFollower,
  htmlRenderThemeFragment,
  htmlRenderThemeMessage,
  htmlRenderUiFragment,
  htmlRenderUiHostMessage,
  type HtmlRenderReference,
  type HtmlRenderTheme,
} from "@t3tools/shared/htmlRender";
import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { msg } from "gt-i18n";
import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, useRootContext, View, type ViewRef } from "nitro-ui-renderer";

import { currentFormattingLocale, m as mNow, useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { refreshAssetUrl, useAssetUrlState, useNewSession } from "../../state/assets.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { readPreferences, savePreferences } from "../../state/preferences.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import {
  setUserInputDrafts,
  userInputDrafts,
  userInputDraftsAtom,
} from "../../state/threadRequests.ts";
import { armLiveActivityForThread } from "../../state/threadRun.ts";
import { sendMessage } from "../../state/threads.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { alert } from "../../ui/uikit.ts";
import { type PostToPage, WebView } from "../../ui/WebView.tsx";
import { useScreenSize, useTimelineEmbedWidth } from "./embedWidth.ts";
import { useHtmlRenderTheme } from "./htmlRenderTheme.ts";

const ROW_BOTTOM_MARGIN = 8;
const ACTION_ROW_HEIGHT = 32;
const FULL_SCREEN_GUTTER = 16;

const OVERFLOW_MESSAGE_TYPE = "t3-html-render-overflow";
const HEIGHT_MESSAGE_TYPE = "t3-html-render-height";
const MIN_FORM_HEIGHT = 120;
const MAX_FORM_SCREEN_SHARE = 0.6;

// A top-level page reports no size of its own, unlike one in a web frame.
const HEIGHT_SCRIPT = `(function(){var last;function report(){var d=document.documentElement,h=d.getBoundingClientRect().height;if(d.scrollHeight>d.clientHeight)h=Math.max(h,d.scrollHeight);h=Math.ceil(h);var k=h+","+window.innerWidth;if(k===last)return;last=k;window.ReactNativeWebView.postMessage(JSON.stringify({type:${JSON.stringify(HEIGHT_MESSAGE_TYPE)},height:h,width:window.innerWidth}));}report();if(window.ResizeObserver){var r=new ResizeObserver(report);r.observe(document.documentElement);if(document.body)r.observe(document.body);}window.addEventListener("resize",report);})();true;`;

/** Pages this app session already showed, which open without their entrance animation. */
const shownPages = new Set<string>();
/** Pages whose message is on its way, so a second tap cannot send it twice. */
const sendingPages = new Set<string>();
/** The last height an interactive page took at a width, so a remounted row does not jump. */
const pageHeights = new Map<string, number>();

// apps/mobile's HtmlRenderWebView: an inline frame reports whether its page overflows, and only
// then takes scroll gestures from the timeline.
const OVERFLOW_SCRIPT = `(function(){var last;function report(){var d=document.documentElement,b=document.body;var x=Math.max(d.scrollWidth,b?b.scrollWidth:0)>window.innerWidth+1,y=Math.max(d.scrollHeight,b?b.scrollHeight:0)>window.innerHeight+1,o=x+","+y;if(o===last)return;last=o;window.ReactNativeWebView.postMessage(JSON.stringify({type:${JSON.stringify(OVERFLOW_MESSAGE_TYPE)},x:x,y:y}));}report();if(window.ResizeObserver){var r=new ResizeObserver(report);r.observe(document.documentElement);if(document.body)r.observe(document.body);}window.addEventListener("resize",report);})();true;`;

type Overflow = { readonly x: boolean; readonly y: boolean };

const NO_OVERFLOW: Overflow = { x: false, y: false };

function parseMessage(data: string): unknown {
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  return message;
}

function readOverflowMessage(message: unknown): Overflow | null {
  return typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === OVERFLOW_MESSAGE_TYPE &&
    "x" in message &&
    typeof message.x === "boolean" &&
    "y" in message &&
    typeof message.y === "boolean"
    ? { x: message.x, y: message.y }
    : null;
}

function readHeightMessage(message: unknown) {
  return typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === HEIGHT_MESSAGE_TYPE &&
    "height" in message &&
    typeof message.height === "number" &&
    message.height > 0 &&
    "width" in message &&
    typeof message.width === "number"
    ? { height: message.height, width: message.width }
    : null;
}

const savedUiStyle = () => parseHtmlRenderUiStyle(readPreferences().uiPageStyle);

function htmlRenderResource(attachmentId: string, title: string) {
  return {
    _tag: "attachment",
    attachmentId,
    fileName: htmlRenderFileName(title),
    mimeType: "text/html",
    disposition: "inline",
  } as const;
}

interface HtmlRenderFrameProps {
  readonly uri: string;
  readonly onCite?: ((text: string) => boolean) | undefined;
  readonly nested: boolean;
  readonly onLoad: () => void;
  readonly onLoadError?: () => void;
  /** The environment and attachment, which name the page. */
  readonly pageKey: string;
  /** Holds a way to post into the page's own window while the view exists. */
  readonly windowRef?: RefObject<PostToPage | null>;
  readonly onMessage?: (message: unknown) => void;
  /** The page's content height, for a frame that follows it. */
  readonly onHeight?: (height: number, width: number) => void;
}

/**
 * An agent's HTML render: only its own document may load in the top frame, and links it opens go
 * to Safari. Theme changes reach the loaded page as host-context messages.
 */
function HtmlRenderFrame(props: HtmlRenderFrameProps) {
  const { windowRef } = props;
  const m = useMessages();
  const colors = useTheme();
  const [selected, setSelected] = useState("");
  const { top } = useSafeArea("top");
  const [citeTop, setCiteTop] = useState(8);
  const container = useRef<ViewRef>(null);
  const root = useRootContext();
  const theme = useHtmlRenderTheme();
  const [initialTheme] = useState(theme);
  // Fixed for the frame's life: a changed fragment would reload the page.
  const [fragment] = useState(
    () =>
      htmlRenderThemeFragment(initialTheme) +
      htmlRenderUiFragment({ style: savedUiStyle(), seen: shownPages.has(props.pageKey) }),
  );
  const [generation, setGeneration] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [overflow, setOverflow] = useState(NO_OVERFLOW);
  const crashes = useRef(0);
  const post = useRef<PostToPage | null>(null);
  const shownTheme = useRef<HtmlRenderTheme | null>(null);
  useEffect(() => {
    if (shownTheme.current === null || shownTheme.current === theme) return;
    shownTheme.current = theme;
    post.current?.(htmlRenderThemeMessage(theme));
  }, [theme]);
  const restart = () => {
    crashes.current += 1;
    if (crashes.current > 1) {
      props.onLoadError?.();
      return;
    }
    setSelected("");
    shownTheme.current = null;
    setLoaded(false);
    setOverflow(NO_OVERFLOW);
    setGeneration((value) => value + 1);
  };
  return (
    <View
      ref={container}
      layout={
        props.nested
          ? { flex: 1 }
          : { flex: 1, paddingLeft: FULL_SCREEN_GUTTER, paddingRight: FULL_SCREEN_GUTTER }
      }
      style={props.nested ? undefined : { background: theme.variables["--background"] }}
    >
      <WebView
        key={generation}
        source={{ url: props.uri + fragment }}
        layout={{ flex: 1 }}
        opensLinksExternally
        nested={props.nested}
        scrollEnabled={!props.nested || overflow.x || overflow.y}
        injectedScript={
          (props.nested ? OVERFLOW_SCRIPT : "") +
          (props.onHeight ? HEIGHT_SCRIPT : "") +
          HTML_RENDER_NATIVE_SELECTION_SCRIPT
        }
        onAttach={(send, run) => {
          post.current = send;
          // The kit only takes messages from its own window; Android's post names no source.
          const postToWindow: PostToPage = (message) =>
            run(`window.postMessage(${JSON.stringify(message)},"*");true;`);
          if (windowRef) windowRef.current = postToWindow;
          return () => {
            if (post.current === send) post.current = null;
            if (windowRef?.current === postToWindow) windowRef.current = null;
          };
        }}
        onLoadEnd={() => {
          shownPages.add(props.pageKey);
          setLoaded(true);
          props.onLoad();
          shownTheme.current = theme;
          if (theme !== initialTheme) post.current?.(htmlRenderThemeMessage(theme));
        }}
        onLoadError={() => props.onLoadError?.()}
        onTerminate={restart}
        onMessage={(data) => {
          const message = parseMessage(data);
          const selection = readHtmlRenderSelection(message);
          if (selection !== undefined) setSelected(selection?.text ?? "");
          if (selection && props.nested && container.current) {
            const frame = container.current.getFrameInWindow();
            const screen = root.view.getFrameInWindow();
            setCiteTop(
              htmlRenderCiteTop({
                selection,
                frame: { top: frame.y, height: frame.height },
                screen: { top: screen.y, height: screen.height },
              }),
            );
          }
          const next = props.nested ? readOverflowMessage(message) : null;
          if (next !== null) setOverflow(next);
          const size = readHeightMessage(message);
          if (size !== null) props.onHeight?.(size.height, size.width);
          const style = readHtmlRenderUiStyle(message);
          if (style) void savePreferences({ uiPageStyle: formatHtmlRenderUiStyle(style) });
          props.onMessage?.(message);
        }}
      />
      {props.onCite && selected ? (
        <Pressable
          layout={{
            position: "absolute",
            top: props.nested ? citeTop : top + 8,
            right: 12,
            padding: 10,
            minHeight: HTML_RENDER_CITE_HEIGHT,
            justifyContent: "center",
          }}
          style={{ background: colors.card, cornerRadius: 10 }}
          onPress={() => {
            if (selected.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH) {
              alert(
                m(msg("Quote is too long")),
                m(
                  msg`Select up to ${{ max: ASSISTANT_CITATION_MAX_TEXT_LENGTH.toLocaleString(currentFormattingLocale()) }} characters to cite.`,
                ),
              );
              return;
            }
            if (props.onCite?.(selected)) setSelected("");
          }}
        >
          <Text color={colors.foreground}>
            {m(msg({ context: "verb, quote selected text" })`Cite`)}
          </Text>
        </Pressable>
      ) : null}
      {loaded ? null : (
        <View
          layout={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ActivityIndicator />
        </View>
      )}
    </View>
  );
}

interface HtmlRenderPage {
  /** `null` until the URL is known, and while the page has failed. */
  readonly uri: string | null;
  readonly key: string;
  readonly failed: boolean;
  readonly handleLoad: () => void;
  readonly handleLoadError: () => void;
  /** Loads a page again that failed or has not finished. */
  readonly handleNewSession: () => void;
  readonly reload: () => void;
}

/** A page's URL while it can be shown. A failed load is tried once more by itself. */
function useHtmlRenderPage(environmentId: EnvironmentId, resource: AssetResource): HtmlRenderPage {
  const asset = useAssetUrlState(environmentId, resource);
  // Signed URLs are re-minted periodically; following them would reload the page.
  const [uri, setUri] = useState<string | null>(null);
  if (uri === null && asset._tag === "Success") setUri(asset.url);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retried = useRef(false);
  const loaded = useRef(false);
  const handleLoadError = () => {
    if (retried.current) {
      setFailed(true);
      return;
    }
    retried.current = true;
    void refreshAssetUrl(environmentId, resource).then((next) => {
      loaded.current = false;
      setFailed(next === null);
      if (next === null) return;
      if (next !== uri) setUri(next);
      else setAttempt((value) => value + 1);
    });
  };
  const reload = () => {
    retried.current = false;
    setFailed(false);
    if (uri === null) {
      void refreshAssetUrl(environmentId, resource).then((next) => next !== null && setUri(next));
    }
  };
  return {
    uri: failed ? null : uri,
    key: `${uri}:${attempt}`,
    failed: failed || (uri === null && asset._tag === "Failure"),
    handleLoad: () => {
      loaded.current = true;
    },
    handleLoadError,
    handleNewSession: () => {
      if (uri === null || (loaded.current && !failed)) return;
      retried.current = false;
      handleLoadError();
    },
    reload,
  };
}

/** Mounted only for a page that failed: a thread can show many that need not follow the connection. */
function NewSessionListener(props: {
  readonly environmentId: EnvironmentId;
  readonly onSession: () => void;
}) {
  useNewSession(props.environmentId, props.onSession);
  return null;
}

function PageUnavailable(props: { readonly onReload: () => void }) {
  const theme = useTheme();
  const m = useMessages();
  return (
    <Pressable
      onPress={props.onReload}
      layout={{ flex: 1, alignItems: "center", justifyContent: "center" }}
    >
      <Text fontSize={14} color={theme.muted}>
        {m(msg("Page unavailable"))}
      </Text>
    </Pressable>
  );
}

/**
 * A rendered page's side of the thread: an interactive one gets its saved answers back, and may
 * send a message as the reader.
 */
function useThreadPage(input: {
  readonly threadRef: ScopedThreadRef;
  readonly attachmentId: string;
  readonly interactive: boolean;
  readonly canSend: boolean;
}) {
  const m = useMessages();
  const { threadRef, attachmentId, interactive, canSend } = input;
  const key = `${threadRef.environmentId}:${attachmentId}`;
  const windowRef = useRef<PostToPage | null>(null);
  const restore = () => {
    if (!interactive) return;
    const saved = readUiPageState(key);
    windowRef.current?.(
      htmlRenderUiHostMessage({
        state: saved.state,
        canSend,
        sent: saved.sent,
        otherLabel: m(msg("Other…")),
        style: savedUiStyle(),
      }),
    );
  };
  useEffect(() => {
    if (interactive) windowRef.current?.(htmlRenderUiHostMessage({ canSend }));
  }, [interactive, canSend]);
  // The same page may have been answered or sent full screen.
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const restoreOnFocus = useEffectEvent(restore);
  useEffect(() => navigation.addListener("focus", () => restoreOnFocus()), [navigation]);
  const send = async (text: string) => {
    sendingPages.add(key);
    const result = await sendMessage({ ...threadRef, text });
    sendingPages.delete(key);
    const sent = result?._tag === "Success";
    if (sent) {
      saveUiPageState(key, { sent: true });
      armLiveActivityForThread(threadRef, text.split("\n")[0]?.slice(0, 60) ?? "");
    } else {
      alert(
        mNow(msg("Request failed.")),
        result === null
          ? mNow(msg("This thread is still loading."))
          : (atomCommandFailureMessage(result, mNow) ?? undefined),
      );
    }
    windowRef.current?.(htmlRenderUiHostMessage({ sent }));
  };
  return {
    pageKey: key,
    windowRef,
    onMessage: (message: unknown) => {
      if (!interactive) return;
      const report = readHtmlRenderUiState(message);
      if (report) {
        if (report.ready) restore();
        else saveUiPageState(key, { state: { values: report.values, other: report.other } });
      }
      const text = readHtmlRenderUiMessage(message);
      if (text !== undefined && canSend && !readUiPageState(key).sent && !sendingPages.has(key)) {
        void send(text);
      }
    },
  };
}

/** A page at its container's height, or what stands in while it has none. */
function InlinePage(
  props: Omit<HtmlRenderFrameProps, "uri" | "nested" | "onLoad" | "onLoadError"> & {
    readonly environmentId: EnvironmentId;
    readonly page: HtmlRenderPage;
  },
) {
  const { environmentId, page, ...frame } = props;
  if (page.uri !== null) {
    return (
      <HtmlRenderFrame
        {...frame}
        key={page.key}
        uri={page.uri}
        nested
        onLoad={page.handleLoad}
        onLoadError={page.handleLoadError}
      />
    );
  }
  return page.failed ? (
    <>
      <NewSessionListener environmentId={environmentId} onSession={page.handleNewSession} />
      <PageUnavailable onReload={page.reload} />
    </>
  ) : (
    <View layout={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator />
    </View>
  );
}

/** The page an agent drew for its questions; its fields fill the card's drafts. */
export function QuestionFormPage(props: {
  readonly threadRef: ScopedThreadRef;
  readonly request: ThreadPendingUserInput;
  readonly form: NonNullable<ThreadPendingUserInput["form"]>;
}) {
  const m = useMessages();
  const { threadRef, request } = props;
  const { environmentId } = threadRef;
  const { attachmentId, title } = props.form;
  const page = useHtmlRenderPage(environmentId, htmlRenderResource(attachmentId, title));
  const [height, setHeight] = useState(props.form.height);
  const [follow] = useState(htmlRenderHeightFollower);
  const windowRef = useRef<PostToPage | null>(null);
  const screen = useScreenSize();
  return (
    <View
      layout={{
        height: Math.max(
          MIN_FORM_HEIGHT,
          Math.min(height, Math.round(screen.height * MAX_FORM_SCREEN_SHARE)),
        ),
        minHeight: MIN_FORM_HEIGHT,
        flexShrink: 1,
      }}
    >
      <InlinePage
        environmentId={environmentId}
        page={page}
        pageKey={`${environmentId}:${attachmentId}`}
        windowRef={windowRef}
        onHeight={(reported, width) => follow(reported, width, setHeight)}
        onMessage={(message) => {
          const report = readHtmlRenderUiState(message);
          if (!report) return;
          if (!report.ready) {
            setUserInputDrafts(
              threadRef,
              request,
              userInputDraftsFromForm(request.questions, report),
            );
            return;
          }
          const drafts = userInputDrafts(
            appAtomRegistry.get(userInputDraftsAtom),
            threadRef,
            request,
          );
          const drafted = Object.values(drafts).some(
            (draft) => draft.customAnswer !== undefined || draft.selectedOptionValues !== undefined,
          );
          // With nothing drafted, what the agent preselected on the page is the answer.
          if (!drafted) {
            setUserInputDrafts(
              threadRef,
              request,
              userInputDraftsFromForm(request.questions, report),
            );
          }
          windowRef.current?.(
            htmlRenderUiHostMessage({
              state: drafted ? formStateFromUserInputDrafts(request.questions, drafts) : undefined,
              otherLabel: m(msg("Other…")),
              style: savedUiStyle(),
            }),
          );
        }}
      />
    </View>
  );
}

/** apps/mobile's ThreadHtmlRender: the page at its measured height, with a full-screen button. */
export function TimelineHtmlRender(props: {
  readonly citeItemId: TurnItemId | undefined;
  readonly canQuote: boolean;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly render: HtmlRenderReference;
  /** This connection may operate the thread, which takes messages. */
  readonly canSend: boolean;
}) {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const width = useTimelineEmbedWidth();
  const { attachmentId, title, interactive } = props.render;
  // An interactive page changes height as it is used, so its frame follows the content.
  const heightKey = `${props.environmentId}:${attachmentId}:${width}`;
  const [followed, setFollowed] = useState<{ readonly height: number }>();
  const [follow] = useState(htmlRenderHeightFollower);
  // A width the page has not reported for yet, as during rotation, keeps the last height.
  const height =
    (interactive ? (pageHeights.get(heightKey) ?? followed?.height) : undefined) ??
    htmlRenderFrameHeight(props.render, width);
  const resource = htmlRenderResource(attachmentId, title);
  const page = useHtmlRenderPage(props.environmentId, resource);
  const threadPage = useThreadPage({
    threadRef: props,
    attachmentId,
    interactive: interactive === true,
    canSend: props.canSend,
  });
  return (
    <View layout={{ paddingLeft: 16, paddingRight: 16, marginBottom: ROW_BOTTOM_MARGIN }}>
      <View
        layout={{
          height: ACTION_ROW_HEIGHT,
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "flex-end",
        }}
      >
        {page.uri !== null ? (
          <Pressable
            onPress={() =>
              navigation.navigate("HtmlRender", {
                environmentId: props.environmentId,
                threadId: props.threadId,
                ...(props.citeItemId ? { citeItemId: props.citeItemId } : {}),
                attachmentId,
                title,
                ...(interactive ? { interactive, canSend: props.canSend } : {}),
              })
            }
            accessibilityTitle={m(msg`Open ${{ title }}`)}
            layout={{
              width: 28,
              height: 28,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
            }}
            style={{
              background: themeColorWithAlpha(theme.card, 0.8),
              borderColor: themeColorWithAlpha(theme.border, 0.6),
              cornerRadius: 14,
            }}
          >
            <Icon name="arrow.up.left.and.arrow.down.right" size={12} color={theme.iconSubtle} />
          </Pressable>
        ) : null}
      </View>
      <View layout={{ height }}>
        <InlinePage
          {...threadPage}
          environmentId={props.environmentId}
          page={page}
          {...(interactive
            ? {
                onHeight: (reported: number, frameWidth: number) =>
                  follow(reported, frameWidth, (next) => {
                    pageHeights.set(heightKey, next);
                    setFollowed({ height: next });
                  }),
              }
            : {})}
          onCite={
            props.citeItemId && props.canQuote
              ? (text) =>
                  insertComposerCitation(props, htmlRenderCitation(props, props.citeItemId!, text))
              : undefined
          }
        />
      </View>
    </View>
  );
}

/** A render full screen, as apps/mobile's attachment screen shows one. */
export function HtmlRenderScreen() {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const theme = useTheme();
  const params = useRoute().params as DetailRoutes["HtmlRender"];
  const locked = useComposerQuoteLocked(params);
  const resource = htmlRenderResource(params.attachmentId, params.title);
  const page = useHtmlRenderPage(params.environmentId, resource);
  // Android sets no time limit, so a load over a connection that went silent never fails.
  useNewSession(params.environmentId, page.handleNewSession);
  const canOperate = useEnvironmentScope(params.environmentId, AuthOrchestrationOperateScope);
  const threadPage = useThreadPage({
    threadRef: params,
    attachmentId: params.attachmentId,
    interactive: params.interactive === true,
    canSend: params.canSend === true && canOperate,
  });
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      {page.uri !== null ? (
        <HtmlRenderFrame
          {...threadPage}
          key={page.key}
          uri={page.uri}
          onCite={
            params.citeItemId && !locked
              ? (text) => {
                  const inserted = insertComposerCitation(
                    params,
                    htmlRenderCitation(params, params.citeItemId!, text),
                  );
                  if (inserted) navigation.goBack();
                  return inserted;
                }
              : undefined
          }
          nested={false}
          onLoad={page.handleLoad}
          onLoadError={page.handleLoadError}
        />
      ) : page.failed ? (
        <PageUnavailable onReload={page.reload} />
      ) : (
        <View layout={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator />
        </View>
      )}
    </View>
  );
}
