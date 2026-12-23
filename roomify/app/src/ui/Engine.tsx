import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { ENGINE_HTML } from "../generated/engine";
import { makeHandle, type EngineHandle, type EngineProps } from "./engineTypes";

/** On phones the same 3D engine runs in a WebView, which also works in Expo Go. */
export const Engine = forwardRef<EngineHandle, EngineProps>(function Engine({ style, onEvent, label, hidden }, ref) {
  const web = useRef<WebView<object>>(null);
  // JSON inside a script: escape the characters JavaScript treats as line breaks.
  const h = useMemo(() => makeHandle((m) => web.current?.injectJavaScript(`window.roomify.handle(${JSON.stringify(m).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")});true;`)), []);
  useImperativeHandle(ref, () => h.handle, [h]);
  useEffect(() => () => h.reset(), [h]);
  return (
    <View accessibilityLabel={label} pointerEvents={hidden ? "none" : "auto"} style={[{ flex: 1 }, hidden && { position: "absolute", width: 2, height: 2, opacity: 0.01 }, style]}>
      <WebView<object>
        ref={web} source={{ html: ENGINE_HTML }} originWhitelist={["about:*"]} style={{ flex: 1, backgroundColor: "transparent" }}
        scrollEnabled={false} bounces={false} overScrollMode="never" setSupportMultipleWindows={false} allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mixedContentMode="compatibility"
        onContentProcessDidTerminate={() => { h.reset(); web.current?.reload(); }}
        onMessage={(e) => { try { const m = JSON.parse(e.nativeEvent.data); h.receive(m); onEvent?.(m); } catch { /* not ours */ } }}
      />
    </View>
  );
});
