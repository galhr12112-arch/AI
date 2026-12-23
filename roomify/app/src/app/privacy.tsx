import { View } from "react-native";
import { useSession } from "../lib/session";
import { Page, T } from "../ui/kit";

export default function Privacy() {
  const { config } = useSession();
  const s: [string, string][] = [
    ["What we keep", "Your photos, the designs made from them, your messages to the assistant and, if you make an account, your email and a scrambled (hashed) password. We remove location and camera details from every photo when it arrives, apart from the lens angle, which helps to measure the room."],
    ["Who sees your photos", config!.notices.length ? `${config!.notices.join(" ")} Your 3D room is measured and built on our own server.` : "Nobody else. No outside AI service is connected. Your 3D room is measured and built on our own server."],
    ["Links you share", "A share link shows one before and after to anyone who has it. You can switch it off at any time from the share screen."],
    ["What we don't do", "No ads, no tracking across other apps, and we don't sell your data."],
    ["Deleting", "Deleting a room, a version or your account removes the photos from our database straight away. Copies in someone's browser or in a post you shared are out of our reach."],
  ];
  return <Page back="/you" title="Your photos and privacy" max={620}>{s.map(([h, b]) => <View key={h} style={{ gap: 7 }}><T v="heading">{h}</T><T soft>{b}</T></View>)}</Page>;
}
