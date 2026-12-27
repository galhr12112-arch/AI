import { router } from 'expo-router';
import { Empty, Header, Screen } from '@/ui/kit';
export default function NotFound() { return <Screen><Header title="Nothing here" /><Empty title="That link doesn’t go anywhere" body="It may be from an older version of the app." action="Go to today" onAction={() => router.replace('/')} /></Screen>; }
