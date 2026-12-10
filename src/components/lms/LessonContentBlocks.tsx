import type { HeadlessLmsLesson } from '../../api/api';
import { EducationVideoPlayer } from './EducationVideoPlayer';

function LessonBlock({ block }: { block: HeadlessLmsLesson['blocks'][number] }) {
  if ('items' in block) {
    const List = block.type === 'ordered-list' ? 'ol' : 'ul';
    return <List className={`space-y-1 pl-6 ${block.type === 'ordered-list' ? 'list-decimal' : 'list-disc'}`}>
      {block.items.map((item, index) => <li key={index} className="break-words">{item}</li>)}
    </List>;
  }
  if (block.type === 'heading') return <h3 className="text-lg font-semibold text-slate-900">{block.text}</h3>;
  if (block.type === 'quote') return <blockquote className="border-l-2 border-indigo-300 pl-4">{block.text}</blockquote>;
  if (block.type === 'code') return <pre className="overflow-x-auto rounded bg-slate-100 p-3">{block.text}</pre>;
  return <p className="whitespace-pre-wrap">{block.text}</p>;
}

export function LessonContentBlocks({ blocks }: { blocks: HeadlessLmsLesson['blocks'] }) {
  return <>{blocks.map((block, index) => <LessonBlock key={index} block={block} />)}</>;
}

export function LessonReadingContent({ lesson, hasDocuments }: {
  lesson: Pick<HeadlessLmsLesson, 'title' | 'blocks' | 'resources' | 'videos'>;
  hasDocuments: boolean;
}) {
  const videos = lesson.videos ?? [];
  const videoUrls = new Set(videos.map(video => video.url));
  const resources = lesson.resources.filter(resource => !videoUrls.has(resource.url));

  return <>
    {lesson.blocks.length > 0 && <div className="space-y-4 break-words leading-relaxed text-slate-800">
      <LessonContentBlocks blocks={lesson.blocks} />
    </div>}
    {!lesson.blocks.length && !resources.length && !videos.length && !hasDocuments && <p>Bu derste açılabilir içerik bulunamadı.</p>}
    {videos.length > 0 && <section aria-label="Ders videoları" className="space-y-2">
      <h3 className="font-semibold">{videos.length === 1 ? 'Ders videosu' : 'Ders videoları'}</h3>
      <ul className="space-y-3">
        {videos.map((video, index) => <li key={video.url} className="min-w-0">
          {videos.length > 1 && <p className="text-sm font-medium">Video {index + 1}</p>}
          <EducationVideoPlayer title={videos.length === 1 ? lesson.title : lesson.title + ' · Video ' + (index + 1)} playback={video.playback} />
          <a href={video.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-indigo-700 underline">
            Videoyu yeni sekmede aç
          </a>
        </li>)}
      </ul>
    </section>}
    {resources.length > 0 && <section aria-label="Ders kaynakları">
      <h3 className="mb-2 font-semibold">Ders kaynakları</h3>
      <ul className="space-y-2 text-sm">
        {resources.map(resource => <li key={resource.url} className="break-words">
          <a href={resource.url} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-700 underline">
            {resource.label}
          </a>
        </li>)}
      </ul>
    </section>}
  </>;
}
