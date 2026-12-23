import { Linking, View } from "react-native";
import { Page, T, Tap } from "../ui/kit";

const LIST: { title: string; body: string; links: [string, string][] }[] = [
  { title: "Furniture", body: "Most pieces are 3D models of real products from Amazon Berkeley Objects. Data and models: Amazon.com. Dataset built by Matthieu Guillaumin, Thomas Dideriksen, Kenan Deng and Himanshu Arora (Amazon.com), Jasmine Collins and Jitendra Malik (UC Berkeley). Licensed under CC BY 4.0. We simplified and recompressed the models, renamed the products and allow recolouring. Amazon doesn't endorse Roomify, and nothing here is for sale.", links: [["Amazon Berkeley Objects", "https://amazon-berkeley-objects.s3.amazonaws.com/index.html"], ["CC BY 4.0 licence", "https://creativecommons.org/licenses/by/4.0/"]] },
  { title: "Plants and flowers", body: "Potted plant by Rico Cilliers (Poly Haven, CC0), edited by Eric Chadwick, Darmstadt Graphics Group (CC BY 4.0). We simplified and recompressed it. Glass vase with flowers from the Khronos glTF samples (CC0).", links: [["glTF sample assets", "https://github.com/KhronosGroup/glTF-Sample-Assets"]] },
  { title: "Floors, walls and views", body: "Surface scans and outdoor panoramas from Poly Haven (CC0).", links: [["Poly Haven", "https://polyhaven.com"]] },
  { title: "Reading your photo", body: "Depth Anything V2 (metric indoor, small), D-FINE and PP-MobileSeg, all under the Apache 2.0 licence. They run on our own server.", links: [["Apache 2.0 licence", "https://www.apache.org/licenses/LICENSE-2.0"]] },
  { title: "Built with", body: "three.js, three-mesh-bvh, Expo and React Native (MIT). Bricolage Grotesque and Figtree (SIL Open Font License).", links: [] },
];
export default function Credits() {
  return <Page back="/you" title="Credits" max={620}>{LIST.map((s) => <View key={s.title} style={{ gap: 7 }}><T v="heading">{s.title}</T><T soft>{s.body}</T>{s.links.map(([n, u]) => <Tap key={u} accessibilityRole="link" onPress={() => void Linking.openURL(u)} style={{ minHeight: 40, justifyContent: "center", alignSelf: "flex-start" }}><T style={{ textDecorationLine: "underline" }}>{n}</T></Tap>)}</View>)}</Page>;
}
