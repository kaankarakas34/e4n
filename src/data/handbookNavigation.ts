import { HANDBOOK_TABS, type HandbookTab } from './handbookData';

export const handbookSections = [
  { id: 'ilk-gunum', title: 'İlk günüm', topicIds: ['hos-geldiniz', 'ilk-adimlar'] },
  { id: 'grubum-ve-toplantilar', title: 'Grubum ve toplantılar', topicIds: ['gruplar-toplantilar', 'loncalar-yonetim', 'shuffle'] },
  { id: 'birebir-ve-is-birligi', title: 'Birebir ve iş birliği', topicIds: ['isbirligi'] },
  { id: 'kurallar-ve-uyelik', title: 'Kurallar ve üyelik', topicIds: ['uyelik-meslek', 'etik-gizlilik', 'finans-disiplin', 'puanlama'] },
] as const;

export const handbookRoleLinks = [
  { id: 'grup-baskani', heading: '6.2.', title: 'Grup Başkanı' },
  { id: 'uyelik-isleri', heading: '6.3.', title: 'Üyelik İşleri' },
  { id: 'birebir-koordinatoru', heading: '6.4.', title: 'Birebir Koordinatörü' },
  { id: 'egitim-koordinatoru', heading: '6.5.', title: 'Eğitim Koordinatörü' },
  { id: 'etkinlik-koordinatoru', heading: '6.6.', title: 'Etkinlik Koordinatörü' },
  { id: 'ziyaretci-komitesi', heading: '6.7.', title: 'Ziyaretçi Komitesi' },
  { id: 'sikayetler', heading: '6.8.', title: 'Şikâyetlerin yönlendirilmesi' },
] as const;

const canonicalTabs = new Map(HANDBOOK_TABS.map(tab => [tab.id, tab]));
const shuffleAndPoints = canonicalTabs.get('shuffle-puan');
const scoringStart = shuffleAndPoints?.markdown.search(/^### 5\.3\./m) ?? -1;
const topicForId = (id: string): HandbookTab | undefined => {
  if (!shuffleAndPoints || (id !== 'shuffle' && id !== 'puanlama')) return canonicalTabs.get(id);
  const isShuffle = id === 'shuffle';
  return {
    ...shuffleAndPoints,
    id,
    title: isShuffle ? 'Shuffle' : 'Puanlama ve itiraz',
    summary: isShuffle ? 'Grup rotasyonu, yerleştirme ve toplantı tercihleri.'
      : 'Puan bileşenleri, kayıtlar ve itiraz adımları.',
    markdown: scoringStart < 0 ? shuffleAndPoints.markdown
      : isShuffle ? shuffleAndPoints.markdown.slice(0, scoringStart) : shuffleAndPoints.markdown.slice(scoringStart),
  };
};

export function topicsInHandbookSection(section: typeof handbookSections[number]): HandbookTab[] {
  return section.topicIds.map(topicForId).filter((topic): topic is HandbookTab => !!topic);
}

export const handbookTopics = handbookSections.flatMap(topicsInHandbookSection);

export function handbookTopicForLocation(target: string) {
  const section = handbookSections.find(item => item.id === target);
  const role = handbookRoleLinks.find(item => item.id === target);
  const topic = topicForId(section?.topicIds[0] ?? (role ? 'loncalar-yonetim' : target)) ?? HANDBOOK_TABS[0];
  const navigationId = topic.id === 'shuffle-puan' ? 'shuffle' : topic.id;
  return {
    topic,
    navigationId,
    role,
    section: handbookSections.find(item => item.topicIds.some(id => id === navigationId)) ?? handbookSections[0],
  };
}
