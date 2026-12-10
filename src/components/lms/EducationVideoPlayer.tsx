import { useState } from 'react';
import type { OrientationVideoPlayback } from '../../api/api';

export function EducationVideoPlayer({ title, playback }: { title: string; playback: OrientationVideoPlayback }) {
  const [opened, setOpened] = useState(false);

  return <details className="mt-2" onToggle={event => setOpened(event.currentTarget.open)}>
    <summary className="w-fit cursor-pointer rounded text-sm font-semibold text-indigo-700 underline focus-visible:outline">
      Videoyu oynat
    </summary>
    {opened && (playback.type === 'youtube' ? (
      <iframe className="mt-3 aspect-video w-full rounded bg-black" src={playback.src} title={title}
        referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
    ) : (
      <video className="mt-3 aspect-video w-full rounded bg-black" src={playback.src}
        aria-label={title} controls playsInline preload="metadata" />
    ))}
  </details>;
}
