import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 54.6886 / 56.96;
  return (
    <Svg
      accessibilityLabel="K-code"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="15.5309 37 54.6886 56.96"
    >
      <ThemedPath
        d="M15.531 41.368A4.368 4.368 0 0 1 24.267 41.368L24.267 89.592A4.368 4.368 0 0 1 15.531 89.592ZM49.111 37.985A4.368 4.368 0 0 1 54.636 44.751L25.108 68.863A4.368 4.368 0 0 1 19.582 62.097ZM25.999 63.887A4.368 4.368 0 0 1 33.019 58.687L53.986 86.992A4.368 4.368 0 0 1 46.966 92.192ZM59.474 93.96A2.359 2.359 0 0 1 59.474 89.242L67.861 89.242A2.359 2.359 0 0 1 67.861 93.96Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
