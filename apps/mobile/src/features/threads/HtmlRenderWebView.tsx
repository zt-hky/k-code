import { ASSISTANT_CITATION_MAX_TEXT_LENGTH } from "@t3tools/contracts/assistantCitations";
import {
  HTML_RENDER_CITE_HEIGHT,
  htmlRenderCiteTop,
} from "@t3tools/client-runtime/html-render-citation";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { useNavigation } from "@react-navigation/native";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { readUiPageState, saveUiPageState } from "@t3tools/client-runtime/state/ui-page-state";
import {
  clampHtmlRenderFitHeight,
  formatHtmlRenderUiStyle,
  HTML_RENDER_NATIVE_OPEN_IMAGE_SCRIPT,
  HTML_RENDER_NATIVE_SELECTION_SCRIPT,
  readHtmlRenderSelection,
  htmlRenderFileName,
  htmlRenderFrameHeight,
  htmlRenderHeightFollower,
  htmlRenderThemeFragment,
  htmlRenderThemeMessage,
  htmlRenderUiFragment,
  htmlRenderUiHostMessage,
  parseHtmlRenderUiStyle,
  readHtmlRenderImageRequest,
  readHtmlRenderUiMessage,
  readHtmlRenderUiState,
  readHtmlRenderUiStyle,
  type HtmlRenderReference,
  type HtmlRenderTheme,
  type HtmlRenderUiState,
} from "@t3tools/shared/htmlRender";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T, useGT } from "gt-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Dimensions,
  Platform,
  Pressable,
  View,
  type ColorValue,
  type ViewInstance,
} from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { useBarOverlap } from "../../components/ui/useBarInset";
import { SymbolView } from "../../components/ui/AppSymbol";
import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { mobileHtmlRenderTheme } from "../../lib/htmlRenderTheme";
import { useCutWebViewLoad } from "../../lib/useCutWebViewLoad";
import { useStableCallback } from "../../lib/useStableCallback";
import { useOpenPullRequest } from "../../native/useOpenPullRequest";
import { refreshAssetUrl, useAssetUrlState, useNewSession } from "../../state/assets";
import { appAtomRegistry } from "../../state/atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { webViewDecelerationRate } from "../../lib/webViewDecelerationRate";

const ROW_BOTTOM_MARGIN = 8;
const ACTION_ROW_HEIGHT = 32;
const FULL_SCREEN_GUTTER = 16;

export function htmlRenderRowHeight(frameHeight: number) {
  return ACTION_ROW_HEIGHT + frameHeight + ROW_BOTTOM_MARGIN;
}

export function useHtmlRenderTheme() {
  const { themeId, themeAppearance, themeVariables, systemColorsActive } =
    useAppearancePreferences();
  return mobileHtmlRenderTheme({
    themeId,
    appearance: themeAppearance,
    variables: themeVariables,
    systemColors: systemColorsActive,
    platform: Platform.OS,
  });
}

function postToPage(view: WebView<object> | null, message: object) {
  view?.injectJavaScript(`window.postMessage(${JSON.stringify(message)}, "*"); true;`);
}

const OVERFLOW_MESSAGE_TYPE = "t3-html-render-overflow";

const OVERFLOW_SCRIPT = `(function(){var last;function report(){var d=document.documentElement,b=document.body;var x=Math.max(d.scrollWidth,b?b.scrollWidth:0)>window.innerWidth+1,y=Math.max(d.scrollHeight,b?b.scrollHeight:0)>window.innerHeight+1,o=x+","+y;if(o===last)return;last=o;window.ReactNativeWebView.postMessage(JSON.stringify({type:${JSON.stringify(OVERFLOW_MESSAGE_TYPE)},x:x,y:y}));}report();if(window.ResizeObserver){var r=new ResizeObserver(report);r.observe(document.documentElement);if(document.body)r.observe(document.body);}window.addEventListener("resize",report);})();true;`;

type Overflow = { readonly x: boolean; readonly y: boolean };

const NO_OVERFLOW: Overflow = { x: false, y: false };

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

const FIT_MESSAGE_TYPE = "t3-html-render-fit";

// A page at the top level posts its size to itself, so a frame that follows it measures here.
// Focus is reported so the keyboard can be tracked as it is for a native field.
const FIT_SCRIPT = `(function(){var last;function post(m){window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:${JSON.stringify(FIT_MESSAGE_TYPE)}},m)));}function measure(){var d=document.documentElement,h=d.getBoundingClientRect().height;h=Math.ceil(d.scrollHeight>d.clientHeight?Math.max(d.scrollHeight,h):h);var k=h+","+window.innerWidth;if(k===last)return;last=k;post({height:h,width:window.innerWidth});}function typing(e){return e.target.matches&&e.target.matches("textarea,input:not([type=radio]):not([type=checkbox]):not([type=range])");}measure();window.addEventListener("resize",measure);if(window.ResizeObserver){var r=new ResizeObserver(measure);r.observe(document.documentElement);if(document.body)r.observe(document.body);}document.addEventListener("focusin",function(e){if(typing(e))post({focused:true});});document.addEventListener("focusout",function(e){if(typing(e))post({focused:false});});})();true;`;

function readFitMessage(message: unknown) {
  return typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === FIT_MESSAGE_TYPE
    ? (message as { height?: number; width?: number; focused?: boolean })
    : null;
}

/** Pages this app session showed, which open without their entrance. */
const seenPages = new Set<string>();

function storedUiStyle() {
  const preferences = appAtomRegistry.get(mobilePreferencesAtom);
  return parseHtmlRenderUiStyle(
    AsyncResult.isSuccess(preferences) ? (preferences.value.htmlRenderUiStyle ?? "") : "",
  );
}

/** What a UI kit page's host does with the page's answers. */
export interface HtmlRenderUiHost {
  /** Posted to the page again when it changes. */
  readonly canSend?: boolean;
  /** `ready` means the page just loaded; the result then answers it. */
  readonly onState: (
    state: HtmlRenderUiState,
    ready: boolean,
  ) => Parameters<typeof htmlRenderUiHostMessage>[0] | undefined;
  /** What to post again when the page's screen regains focus. */
  readonly restore?: () => Parameters<typeof htmlRenderUiHostMessage>[0];
  /** Resolves undefined when the page may not send, else whether the message went. */
  readonly onSend?: (text: string) => Promise<boolean | undefined>;
}

type SendPageMessage = (text: string) => Promise<boolean>;

/** Pages whose message is on its way, so it cannot be sent twice. */
const sendingPages = new Set<string>();
/** How each page opened full screen sends: as it would from the thread under it. */
const fullScreenSenders = new Map<string, SendPageMessage | undefined>();

/** The host of an interactive page in a thread, whose answers last the app session. */
function threadPageHost(pageKey: string, send: SendPageMessage | undefined) {
  const canSend = send !== undefined;
  const restore = () => {
    const saved = readUiPageState(pageKey);
    return { state: saved.state, sent: saved.sent, canSend };
  };
  return {
    canSend,
    restore,
    onState: (state, ready) => {
      // A page that just loaded shows its defaults, not the reader's answers.
      if (ready) return restore();
      saveUiPageState(pageKey, { state });
      return undefined;
    },
    onSend: async (text) => {
      if (!send || sendingPages.has(pageKey) || readUiPageState(pageKey).sent) return undefined;
      sendingPages.add(pageKey);
      const sent = await send(text);
      sendingPages.delete(pageKey);
      if (sent) saveUiPageState(pageKey, { sent });
      return sent;
    },
  } satisfies HtmlRenderUiHost;
}

export const fullScreenPageHost = (pageKey: string) =>
  threadPageHost(pageKey, fullScreenSenders.get(pageKey));

/** The last height each following page reported, by page and width, and by page alone. */
const pageHeights = new Map<string, number>();

/** An inline page's frame height: an interactive one follows its content once it has reported. */
export function htmlRenderPageHeight(
  environmentId: EnvironmentId,
  render: HtmlRenderReference,
  width: number,
) {
  const key = `${environmentId}:${render.attachmentId}`;
  return (
    (render.interactive
      ? (pageHeights.get(`${key}:${width}`) ?? pageHeights.get(key))
      : undefined) ?? htmlRenderFrameHeight(render, width)
  );
}

function parseMessage(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

function imagePreviewSource(message: unknown): FilePreviewSource | null {
  const request = readHtmlRenderImageRequest(message);
  if (request === undefined) return null;
  const gallery = request.images.map((image) => ({
    kind: "image" as const,
    uri: image.src,
    name: image.name,
  }));
  const selected = gallery[request.index];
  return selected ? { ...selected, gallery } : null;
}

const withoutFragment = (url: string) => url.split("#", 1)[0];

export function HtmlRenderWebView(props: {
  readonly uri: string;
  readonly title: string;
  readonly onCite?: ((text: string) => boolean) | undefined;
  readonly nested: boolean;
  readonly onLoad?: () => void;
  readonly onLoadError?: () => void;
  /** Names the page across mounts. */
  readonly pageKey?: string | undefined;
  readonly ui?: HtmlRenderUiHost | undefined;
  /** Set by a frame that follows the page's height. */
  readonly onContentHeight?: ((height: number) => void) | undefined;
  readonly onInputFocusChange?: ((focused: boolean) => void) | undefined;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [selected, setSelected] = useState("");
  const barOverlap = useBarOverlap();
  const [citeTop, setCiteTop] = useState(8);
  const container = useRef<ViewInstance>(null);
  const theme = useHtmlRenderTheme();
  const openLink = useOpenPullRequest();
  const [initialTheme] = useState(theme);
  const [generation, setGeneration] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [overflow, setOverflow] = useState(NO_OVERFLOW);
  const [preview, setPreview] = useState<FilePreviewSource | null>(null);
  const webView = useRef<WebView<object>>(null);
  const crashes = useRef(0);
  const shownTheme = useRef<HtmlRenderTheme | null>(null);
  const [uiFragment] = useState(() =>
    htmlRenderUiFragment({
      style: storedUiStyle(),
      seen: props.pageKey !== undefined && seenPages.has(props.pageKey),
    }),
  );
  const source = { uri: props.uri + htmlRenderThemeFragment(initialTheme) + uiFragment };
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const [followHeight] = useState(htmlRenderHeightFollower);
  const focused = useRef(false);
  const reportFocus = (next: boolean) => {
    if (focused.current === next) return;
    focused.current = next;
    props.onInputFocusChange?.(next);
  };
  // A page removed while one of its fields has focus sends no blur.
  const blurOnUnmount = useStableCallback(() => reportFocus(false));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the keyboard owner when the web view goes away
  useEffect(() => blurOnUnmount, [blurOnUnmount]);
  const navigation = useNavigation();
  // The page may have been answered or sent on another screen.
  const restore = useStableCallback(() => {
    const reply = props.ui?.restore?.();
    if (loaded && reply) {
      postToPage(webView.current, htmlRenderUiHostMessage({ ...reply, style: storedUiStyle() }));
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the screen regaining focus
  useEffect(() => navigation.addListener("focus", restore), [navigation, restore]);
  const canSend = props.ui?.canSend;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- posts a changed permission into the already loaded WebView
  useEffect(() => {
    if (loaded && canSend !== undefined) {
      postToPage(webView.current, htmlRenderUiHostMessage({ canSend }));
    }
  }, [loaded, canSend]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- posts theme changes into the already loaded WebView
  useEffect(() => {
    if (shownTheme.current === null || shownTheme.current === theme) return;
    shownTheme.current = theme;
    postToPage(webView.current, htmlRenderThemeMessage(theme));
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
  const cutLoad = useCutWebViewLoad(() => props.onLoadError?.());
  const scrollable = !props.nested || overflow.x || overflow.y;
  return (
    <View
      ref={container}
      collapsable={false}
      style={
        props.nested
          ? { flex: 1 }
          : {
              flex: 1,
              paddingHorizontal: FULL_SCREEN_GUTTER,
              backgroundColor: theme.variables["--background"],
            }
      }
    >
      <WebView<object>
        key={generation}
        ref={webView}
        source={source}
        accessibilityLabel={props.title}
        style={{ flex: 1, backgroundColor: "transparent" }}
        allowsInlineMediaPlayback
        contentInsetAdjustmentBehavior={props.nested ? "never" : "automatic"}
        bounces={!props.nested}
        showsVerticalScrollIndicator={!props.nested}
        showsHorizontalScrollIndicator={!props.nested}
        scrollEnabled={scrollable}
        decelerationRate={webViewDecelerationRate}
        // Android's patched WebView always keeps horizontal drags. Only pages
        // with vertical overflow hold vertical drags until they reach an edge.
        nestedScrollEnabled={props.nested && overflow.y}
        overScrollMode={props.nested ? "never" : "always"}
        // iOS asks about subframes too, and the default list cancels srcdoc iframes.
        originWhitelist={["http://*", "https://*", "about:srcdoc"]}
        onShouldStartLoadWithRequest={(request) =>
          request.isTopFrame === false ||
          withoutFragment(request.url) === withoutFragment(props.uri)
        }
        onOpenWindow={(event) => {
          const url = event.nativeEvent.targetUrl;
          if (/^https?:/i.test(url)) void openLink(url);
        }}
        onLoadStart={cutLoad.handleLoadStart}
        onLoadProgress={cutLoad.handleLoadProgress}
        onLoad={(event) => void (event.nativeEvent.loading || props.onLoad?.())}
        onLoadEnd={() => {
          cutLoad.handleLoadEnd();
          setLoaded(true);
          if (props.pageKey !== undefined) seenPages.add(props.pageKey);
          shownTheme.current = theme;
          if (theme !== initialTheme) {
            postToPage(webView.current, htmlRenderThemeMessage(theme));
          }
        }}
        onError={props.onLoadError}
        onHttpError={props.onLoadError}
        onContentProcessDidTerminate={restart}
        onRenderProcessGone={restart}
        injectedJavaScript={
          (props.nested ? OVERFLOW_SCRIPT : "") +
          (props.onContentHeight ? FIT_SCRIPT : "") +
          HTML_RENDER_NATIVE_OPEN_IMAGE_SCRIPT +
          HTML_RENDER_NATIVE_SELECTION_SCRIPT
        }
        onMessage={(event: WebViewMessageEvent) => {
          const message = parseMessage(event.nativeEvent.data);
          const image = imagePreviewSource(message);
          if (image !== null) {
            setPreview(image);
            return;
          }
          const fit = readFitMessage(message);
          if (fit !== null) {
            if (fit.focused !== undefined) reportFocus(fit.focused);
            if (fit.height && fit.width && props.onContentHeight) {
              followHeight(fit.height, fit.width, (height) =>
                props.onContentHeight?.(clampHtmlRenderFitHeight(height)),
              );
            }
            return;
          }
          const style = readHtmlRenderUiStyle(message);
          if (style !== undefined) {
            void savePreferences({ htmlRenderUiStyle: formatHtmlRenderUiStyle(style) });
            return;
          }
          const uiState = readHtmlRenderUiState(message);
          if (uiState !== undefined) {
            const { ready, ...state } = uiState;
            const reply = props.ui?.onState(state, ready);
            if (ready && props.ui) {
              postToPage(
                webView.current,
                htmlRenderUiHostMessage({
                  ...reply,
                  otherLabel: gt`Other…`,
                  style: storedUiStyle(),
                }),
              );
            }
            return;
          }
          const text = readHtmlRenderUiMessage(message);
          if (text !== undefined) {
            void props.ui?.onSend?.(text).then((sent) => {
              if (sent !== undefined) {
                postToPage(webView.current, htmlRenderUiHostMessage({ sent }));
              }
            });
            return;
          }
          const selection = readHtmlRenderSelection(message);
          if (selection !== undefined) setSelected(selection?.text ?? "");
          if (selection && props.nested) {
            container.current?.measureInWindow((_x, top, _width, height) =>
              setCiteTop(
                htmlRenderCiteTop({
                  selection,
                  frame: { top, height },
                  screen: { top: 0, height: Dimensions.get("window").height },
                }),
              ),
            );
          }
          const next = props.nested ? readOverflowMessage(message) : null;
          if (next !== null) setOverflow(next);
        }}
      />
      <FilePreviewModal source={preview} onRequestClose={() => setPreview(null)} />
      {props.onCite && selected ? (
        <Pressable
          accessibilityRole="button"
          className="absolute right-3 justify-center rounded-lg bg-card px-4 py-2"
          style={{
            top: props.nested ? citeTop : barOverlap + 8,
            minHeight: HTML_RENDER_CITE_HEIGHT,
          }}
          onPress={() => {
            if (selected.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH) {
              Dialog.alert(
                gt`Quote is too long`,
                gt`Select up to ${{ max: ASSISTANT_CITATION_MAX_TEXT_LENGTH.toLocaleString(locale) }} characters to cite.`,
              );
              return;
            }
            if (props.onCite?.(selected)) setSelected("");
          }}
        >
          <Text className="text-foreground">{gt({
            context: "verb, quote selected text",
          })`Cite`}</Text>
        </Pressable>
      ) : null}
      {loaded ? null : (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <AppActivityIndicator />
        </View>
      )}
    </View>
  );
}

/** Mounted only for a page that failed: a thread can show many that need not follow the connection. */
function NewSessionListener(props: {
  readonly environmentId: EnvironmentId;
  readonly onSession: () => void;
}) {
  useNewSession(props.environmentId, props.onSession);
  return null;
}

/** A stored page in its frame: fetches its signed URL and offers a reload when it fails. */
export function HtmlRenderPage(
  props: Omit<Parameters<typeof HtmlRenderWebView>[0], "uri" | "nested" | "onLoadError"> & {
    readonly environmentId: EnvironmentId;
    readonly attachmentId: string;
    readonly height: number;
    /** Drawn above the frame; `available` is false while there is no page to open. */
    readonly renderHeader?: (available: boolean) => ReactNode;
  },
) {
  const gt = useGT();
  const { environmentId, attachmentId, height, renderHeader, ...page } = props;
  const { title } = page;
  const resource = {
    _tag: "attachment" as const,
    attachmentId,
    fileName: htmlRenderFileName(title),
    mimeType: "text/html",
    disposition: "inline" as const,
  };
  const asset = useAssetUrlState(environmentId, resource);
  const refresh = () => refreshAssetUrl(environmentId, resource).catch(() => null);
  // Signed URLs are re-minted periodically; following them would reload the page.
  const [uri, setUri] = useState<string | null>(null);
  if (uri === null && asset._tag === "Success") setUri(asset.url);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retried = useRef(false);
  const handleLoadError = () => {
    if (retried.current) {
      setFailed(true);
      return;
    }
    retried.current = true;
    void refresh().then((next) => {
      setFailed(next === null);
      if (next === null) return;
      if (next !== uri) setUri(next);
      else setAttempt((value) => value + 1);
    });
  };
  const reload = () => {
    retried.current = false;
    setFailed(false);
    if (uri === null) void refresh().then((next) => next !== null && setUri(next));
  };

  return (
    <>
      {renderHeader?.(uri !== null && !failed)}
      <View style={{ height, flexShrink: 1 }}>
        {uri !== null && !failed ? (
          <HtmlRenderWebView
            {...page}
            key={`${uri}:${attempt}`}
            uri={uri}
            nested
            onLoadError={handleLoadError}
          />
        ) : failed || asset._tag === "Failure" ? (
          <>
            {failed ? (
              <NewSessionListener
                environmentId={environmentId}
                onSession={() => {
                  retried.current = false;
                  handleLoadError();
                }}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Reload ${{ title }}`}
              className="flex-1 items-center justify-center"
              onPress={reload}
            >
              <Text className="text-sm text-foreground-muted">
                <T>Page unavailable</T>
              </Text>
            </Pressable>
          </>
        ) : (
          <View className="flex-1 items-center justify-center">
            <AppActivityIndicator />
          </View>
        )}
      </View>
    </>
  );
}

export function ThreadHtmlRender(props: {
  readonly onCite?: ((text: string) => boolean) | undefined;
  readonly citeItemId: string | undefined;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly render: HtmlRenderReference;
  readonly frameWidth: number;
  readonly iconColor: ColorValue;
  /** Unset when this thread cannot take a message from here. */
  readonly onSendPageMessage: SendPageMessage | undefined;
  /** Takes the row's new height when its page grows or shrinks. */
  readonly onRowHeight: (height: number) => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { attachmentId, title, interactive } = props.render;
  const fileName = htmlRenderFileName(title);
  const pageKey = `${props.environmentId}:${attachmentId}`;
  const [followedHeight, setFollowedHeight] = useState(() =>
    htmlRenderPageHeight(props.environmentId, props.render, props.frameWidth),
  );
  const followContent = (height: number) => {
    pageHeights.set(`${pageKey}:${props.frameWidth}`, height);
    pageHeights.set(pageKey, height);
    setFollowedHeight(height);
    props.onRowHeight(htmlRenderRowHeight(height));
  };

  return (
    <View style={{ marginBottom: ROW_BOTTOM_MARGIN }}>
      <HtmlRenderPage
        environmentId={props.environmentId}
        attachmentId={attachmentId}
        title={title}
        height={
          interactive ? followedHeight : htmlRenderFrameHeight(props.render, props.frameWidth)
        }
        pageKey={pageKey}
        ui={interactive ? threadPageHost(pageKey, props.onSendPageMessage) : undefined}
        onContentHeight={interactive ? followContent : undefined}
        onCite={props.onCite}
        renderHeader={(available) => (
          <View style={{ height: ACTION_ROW_HEIGHT }} className="flex-row items-start justify-end">
            {available ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Open ${{ title }}`}
                hitSlop={8}
                className="h-7 w-7 items-center justify-center rounded-full border border-border/60 bg-card/80"
                onPress={() => {
                  if (interactive) fullScreenSenders.set(pageKey, props.onSendPageMessage);
                  navigation.navigate("ThreadAttachment", {
                    environmentId: String(props.environmentId),
                    threadId: String(props.threadId),
                    attachmentId,
                    name: fileName,
                    mimeType: "text/html",
                    sizeBytes: "0",
                    htmlRender: "1",
                    ...(props.citeItemId ? { citeItemId: props.citeItemId } : {}),
                    ...(interactive ? { interactive: "1" } : {}),
                  });
                }}
              >
                <SymbolView
                  name="arrow.up.left.and.arrow.down.right"
                  size={12}
                  tintColor={props.iconColor}
                  type="monochrome"
                />
              </Pressable>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}
