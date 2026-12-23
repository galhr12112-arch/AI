import { router } from "expo-router";
import { Button, Page, T } from "../ui/kit";
export default function Missing() { return <Page back="/" max={440}><T v="title">This page doesn't exist</T><T soft>The link may be old or mistyped.</T><Button label="Go to Roomify" onPress={() => router.replace("/")} /></Page>; }
