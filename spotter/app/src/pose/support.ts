import { Platform } from 'react-native';
import { DOWNLOAD, ENV, PREVIEW } from '@/config';
import { RULES } from './reps';
/** Hidden entirely in native builds until the pose page is hosted. */
export const poseUrl = PREVIEW || DOWNLOAD ? '' : Platform.OS === 'web' ? '/pose/index.html' : ENV.poseUrl;
export const counterAvailable = !!poseUrl;
export const countable = (id: string) => id in RULES;
