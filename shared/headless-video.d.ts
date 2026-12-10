export function supportedVideo(value: unknown): {
  url: string;
  playback: { type: 'youtube' | 'video'; src: string };
} | null;
