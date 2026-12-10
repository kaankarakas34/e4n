import React, { useState, useMemo, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { SEO } from '../components/SEO';
import { useAuthStore } from '../stores/authStore';
import { HANDBOOK_META, HANDBOOK_TABS, type HandbookTab } from '../data/handbookData';
import { handbookRoleLinks, handbookSections, handbookTopicForLocation, handbookTopics, topicsInHandbookSection } from '../data/handbookNavigation';
import { Button } from '../shared/Button';
import {
  HelpCircle,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Search,
  ArrowLeft,
  Info,
  CheckSquare,
  Share2
} from 'lucide-react';

const searchable = (value: string) => value.toLocaleLowerCase('tr-TR')
  .normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');

// Helper to format inline bold, italic, code, links
function formatInlineText(text: string): React.ReactNode {
  // Split by bold (**text**)
  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*|`.*?`|\[.*?\]\(.*?\))/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-gray-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && !part.startsWith('**')) {
      return (
        <em key={index} className="italic text-gray-800">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={index} className="bg-gray-100 text-red-600 px-1.5 py-0.5 rounded text-xs font-mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[(.*?)\]\((.*?)\)$/);
    if (linkMatch) {
      const isAnchor = linkMatch[2].startsWith('#');
      if (isAnchor) {
        return (
          <Link
            key={index}
            to={linkMatch[2]}
            className="text-red-600 hover:text-red-700 underline font-medium"
          >
            {linkMatch[1]}
          </Link>
        );
      }
      return (
        <a
          key={index}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-red-600 hover:text-red-700 underline font-medium"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return part;
  });
}

interface ParsedBlock {
  type: 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'quote' | 'table' | 'ul' | 'ol' | 'checklist' | 'faq';
  text?: string;
  items?: string[];
  checkItems?: { checked: boolean; text: string }[];
  headers?: string[];
  rows?: string[][];
  faqQuestion?: string;
  faqAnswer?: string;
}

function parseMarkdownToBlocks(md: string): ParsedBlock[] {
  const lines = md.split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '' || line.trim().startsWith('<a id=') || line.trim().startsWith('<!--')) {
      i++;
      continue;
    }

    // Headers
    if (line.startsWith('#### ')) {
      blocks.push({ type: 'h4', text: line.replace('#### ', '').trim() });
      i++;
      continue;
    }
    if (line.startsWith('### ')) {
      blocks.push({ type: 'h3', text: line.replace('### ', '').trim() });
      i++;
      continue;
    }
    if (line.startsWith('## ')) {
      if (/^## SEKME \d+\s/.test(line)) { i++; continue; }
      blocks.push({ type: 'h2', text: line.replace('## ', '').trim() });
      i++;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push({ type: 'h1', text: line.replace('# ', '').trim() });
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'quote', text: quoteLines.join('\n') });
      continue;
    }

    // Table
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      if (tableLines.length >= 2) {
        const headerRow = tableLines[0].split('|').slice(1, -1).map(c => c.trim());
        // Skip separator line (|---|---|)
        const rows = tableLines.slice(2).map(r => r.split('|').slice(1, -1).map(c => c.trim()));
        blocks.push({ type: 'table', headers: headerRow, rows });
        continue;
      }
    }

    // Checklist (- [ ] or - [x])
    if (line.trim().startsWith('- [ ]') || line.trim().startsWith('- [x]')) {
      const checkItems: { checked: boolean; text: string }[] = [];
      while (i < lines.length && (lines[i].trim().startsWith('- [ ]') || lines[i].trim().startsWith('- [x]'))) {
        const checked = lines[i].trim().startsWith('- [x]');
        const text = lines[i].trim().replace(/^- \[[ x]\]\s*/, '');
        checkItems.push({ checked, text });
        i++;
      }
      blocks.push({ type: 'checklist', checkItems });
      continue;
    }

    // Unordered List
    if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
      const items: string[] = [];
      while (i < lines.length && (lines[i].trim().startsWith('- ') || lines[i].trim().startsWith('* '))) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered List
    if (/^\d+\.\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Detect FAQ item: **Question?** \n Answer
    if (line.trim().startsWith('**') && line.trim().endsWith('?**')) {
      const question = line.trim().slice(2, -3);
      i++;
      const ansLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !lines[i].startsWith('#') &&
        !(lines[i].trim().startsWith('**') && lines[i].trim().endsWith('?**'))
      ) {
        ansLines.push(lines[i].trim());
        i++;
      }
      blocks.push({
        type: 'faq',
        faqQuestion: question,
        faqAnswer: ansLines.join(' ')
      });
      continue;
    }

    // Normal Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].startsWith('#') &&
      !lines[i].startsWith('> ') &&
      !(lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) &&
      !lines[i].trim().startsWith('- ') &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().startsWith('**') && lines[i].trim().endsWith('?**')) &&
      !lines[i].trim().startsWith('<a id=') &&
      !lines[i].trim().startsWith('<!--')
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    if (pLines.length > 0) {
      blocks.push({ type: 'p', text: pLines.join(' ') });
    }
  }

  return blocks;
}

export function MemberHandbook() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [openFaqIndices, setOpenFaqIndices] = useState<Record<string, boolean>>({});
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [copyMessage, setCopyMessage] = useState('');
  const tabParam = new URLSearchParams(location.search).get('tab');
  const target = location.hash.slice(1) || tabParam || HANDBOOK_TABS[0].id;
  const { topic: currentTab, navigationId, role, section } = handbookTopicForLocation(target);
  const currentIndex = handbookTopics.findIndex(topic => topic.id === navigationId);
  const prevTab = handbookTopics[currentIndex - 1];
  const nextTab = handbookTopics[currentIndex + 1];

  const handleSelectTab = (tabId: string) => navigate('#' + tabId);
  useEffect(() => {
    setCopyMessage('');
    if (!location.hash && !tabParam) return;
    document.getElementById(role?.id ?? 'handbook-navigation')?.scrollIntoView({ block: 'start' });
  }, [location.hash, tabParam, role?.id]);

  const copyTopic = async () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('tab');
      url.hash = role?.id ?? currentTab.id;
      await navigator.clipboard.writeText(url.toString());
      setCopyMessage('Bağlantı kopyalandı.');
    } catch {
      setCopyMessage('Bağlantıyı adres çubuğundan kopyalayabilirsiniz.');
    }
  };

  // Parsed blocks for current tab
  const blocks = useMemo(() => {
    return parseMarkdownToBlocks(currentTab.markdown);
  }, [currentTab]);

  // Search filter across all tabs
  const searchResults = useMemo(() => {
    const term = searchQuery.trim();
    if (term.length < 2) return null;
    const q = searchable(term);
    const results: { tab: HandbookTab; snippet?: string }[] = [];

    handbookTopics.forEach(t => {
      const lines = t.markdown.split('\n');
      const matched = lines.find(l => !/^(?:<!--|<a id=|## SEKME)/.test(l.trim()) && searchable(l).includes(q));
      if (matched || searchable(t.title).includes(q)) {
        results.push({
          tab: t,
          snippet: matched?.replace(/^[#|>\-*]+\s*/, '').trim()
        });
      }
    });
    return results;
  }, [searchQuery]);

  const toggleFaq = (index: string) => {
    setOpenFaqIndices(prev => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <div className="bg-slate-50 min-h-screen text-slate-800 pt-20">
      <SEO
        title="E4N Üyelik ve Çalışma Rehberi | Topluluk ve Katılım Esasları"
        description="E4N’ye başlangıç, grup toplantıları, birebir görüşmeler, iş birliği ve üyelik kuralları için başvuru rehberi."
        canonical="https://www.event4network.com/rehber"
      />

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="mb-8 space-y-3 border-b border-slate-200 pb-6">
          {user && <Link to="/dashboard" className="inline-flex min-h-10 items-center gap-2 text-sm font-medium underline">
            <ArrowLeft aria-hidden="true" className="size-4" /> Ana sayfaya dön
          </Link>}
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-5xl">E4N Üyelik ve Çalışma Rehberi</h1>
          <p className="max-w-2xl text-slate-700">Üyeliğe hazırlanırken ve grup çalışmalarına katılırken başvurabileceğiniz rehber.</p>
          <details className="max-w-2xl text-sm text-slate-700">
            <summary className="w-fit cursor-pointer font-medium underline">Taslak sürüm {HANDBOOK_META.version.split('-')[0]} · {HANDBOOK_META.updated_at}</summary>
            <p className="mt-3">{HANDBOOK_META.introPurpose}</p>
            <p className="mt-2">{HANDBOOK_META.decisionUpdate}</p>
          </details>
        </header>

        <div className="mb-6">
          <label htmlFor="handbook-search" className="mb-2 block text-sm font-semibold">Rehberde ara</label>
          <div className="relative max-w-xl">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 size-5 -translate-y-1/2 text-slate-500" />
            <input
              id="handbook-search"
              type="text"
              placeholder="Vekil, puanlama veya dondurma"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-20 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600 bg-gray-100 px-2 py-1 rounded"
              >
                Temizle
              </button>
            )}
          </div>

          {/* Search Results Dropdown/Box */}
          {searchResults && (
            <div className="mt-3 bg-white border border-gray-200 rounded-2xl p-4 shadow-lg max-w-2xl">
              <p className="mb-2 text-sm text-slate-600" role="status">{searchResults.length} konu bulundu</p>
              {searchResults.length === 0 ? (
                <p className="text-sm text-gray-500 py-2">Eşleşen kural veya başlık bulunamadı.</p>
              ) : (
                <div className="space-y-3">
                  {searchResults.map((res) => (
                    <Link
                      key={res.tab.id}
                      to={'#' + res.tab.id}
                      onClick={() => setSearchQuery('')}
                      className="block rounded-md border border-slate-200 p-3 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700"
                    >
                      <span className="font-semibold text-slate-950">{res.tab.title}</span>
                      {res.snippet && (
                        <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                          {res.snippet.replace(/[*`]/g, '')}
                        </p>
                      )}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <nav id="handbook-navigation" className="mb-3 grid scroll-mt-24 grid-cols-2 gap-x-4 border-b border-slate-300 sm:grid-cols-4" aria-label="Rehber bölümleri">
          {handbookSections.map(item => <Link key={item.id} to={'#' + item.id}
            aria-current={section.id === item.id ? 'location' : undefined}
            className={`flex min-h-12 items-center border-b-2 px-1 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700 ${section.id === item.id
              ? 'border-red-700 text-red-800' : 'border-transparent text-slate-700 hover:text-slate-950'}`}>
            {item.title}
          </Link>)}
        </nav>
        <nav className="mb-5 flex flex-wrap gap-x-5" aria-label={section.title + ' konuları'}>
          {topicsInHandbookSection(section).map(topic => <Link key={topic.id} to={'#' + topic.id}
            aria-current={navigationId === topic.id ? 'location' : undefined}
            className={`inline-flex min-h-11 items-center py-2 text-sm underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700 ${navigationId === topic.id
              ? 'font-semibold text-red-800' : 'text-slate-700'}`}>
            {topic.title}
          </Link>)}
        </nav>

        <article aria-labelledby="handbook-topic-title" className="mb-8 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 p-5 sm:p-8">
            <div>
              <h2 id="handbook-topic-title" className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">{currentTab.title}</h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-700">{currentTab.summary}</p>
            </div>
            <div>
              <Button variant="outline" onClick={copyTopic}>
                <Share2 aria-hidden="true" className="mr-2 size-4" /> Bağlantıyı kopyala
              </Button>
              {copyMessage && <p role="status" className="mt-2 text-sm text-slate-700">{copyMessage}</p>}
            </div>
          </header>

          {/* Tab Body: Render Blocks */}
          <div className="space-y-6 p-5 sm:p-8">
            {currentTab.id === 'loncalar-yonetim' && <nav className="border-b border-slate-200 pb-4" aria-label="Grup sorumluları">
              <h3 className="mb-2 font-semibold text-slate-950">Grup sorumluları</h3>
              <ul className="grid gap-x-5 sm:grid-cols-2">
                {handbookRoleLinks.map(item => <li key={item.id}>
                  <Link className="inline-flex min-h-11 items-center text-sm font-medium text-red-800 underline" to={'#' + item.id}>{item.title}</Link>
                </li>)}
              </ul>
            </nav>}
            {currentTab.id === 'shuffle' && <Link className="text-sm font-medium text-red-800 underline" to="#puanlama">Puanlama ve itiraz bölümünü aç</Link>}
            {blocks.map((block, idx) => {
              switch (block.type) {
                case 'h1':
                  return (
                    <h1 key={idx} className="text-2xl sm:text-3xl font-black text-gray-900 pt-4 border-b pb-3">
                      {formatInlineText(block.text || '')}
                    </h1>
                  );

                case 'h2':
                  return (
                    <div key={idx} className="pt-2">
                      <div className="inline-block px-3 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-bold uppercase tracking-wider mb-2">
                        {block.text?.split('—')[0]?.trim()}
                      </div>
                      <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                        {formatInlineText(block.text || '')}
                      </h2>
                    </div>
                  );

                case 'h3': {
                  const roleTarget = currentTab.id === 'loncalar-yonetim'
                    ? handbookRoleLinks.find(item => block.text?.startsWith(item.heading))
                    : undefined;
                  return (
                    <h3
                      key={idx}
                      id={roleTarget?.id}
                      className="scroll-mt-24 border-l-2 border-red-700 pl-3 text-lg font-bold text-gray-900 sm:text-xl"
                    >
                      {formatInlineText(block.text || '')}
                    </h3>
                  );
                }

                case 'h4':
                  return (
                    <h4 key={idx} className="text-base font-bold text-gray-800 pt-2">
                      {formatInlineText(block.text || '')}
                    </h4>
                  );

                case 'p':
                  return (
                    <p key={idx} className="text-sm sm:text-base text-gray-700 leading-relaxed">
                      {formatInlineText(block.text || '')}
                    </p>
                  );

                case 'quote':
                  return (
                    <div
                      key={idx}
                      className="bg-red-50/70 border-l-4 border-red-600 p-4 rounded-r-2xl my-4 text-sm text-gray-800 leading-relaxed flex items-start gap-3"
                    >
                      <Info className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                      <div>{formatInlineText(block.text || '')}</div>
                    </div>
                  );

                case 'table':
                  return (
                    <div key={idx} className="overflow-x-auto my-6 rounded-2xl border border-gray-200 shadow-sm">
                      <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
                        <thead className="bg-gray-100/80">
                          <tr>
                            {block.headers?.map((h, hIdx) => (
                              <th
                                key={hIdx}
                                className="px-4 py-3.5 text-xs font-bold text-gray-700 uppercase tracking-wider"
                              >
                                {formatInlineText(h)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 bg-white">
                          {block.rows?.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={rIdx % 2 === 0 ? 'bg-white hover:bg-gray-50/80' : 'bg-gray-50/50 hover:bg-gray-100/60'}
                            >
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-4 py-3 text-gray-700 text-sm leading-relaxed">
                                  {formatInlineText(cell)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );

                case 'ul':
                  return (
                    <ul key={idx} className="space-y-2 my-4 pl-4 text-sm sm:text-base text-gray-700">
                      {block.items?.map((item, iIdx) => (
                        <li key={iIdx} className="flex items-start gap-2.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-600 mt-2 shrink-0"></span>
                          <span>{formatInlineText(item)}</span>
                        </li>
                      ))}
                    </ul>
                  );

                case 'ol':
                  return (
                    <ol key={idx} className="space-y-2.5 my-4 pl-2 text-sm sm:text-base text-gray-700 list-none">
                      {block.items?.map((item, iIdx) => (
                        <li key={iIdx} className="flex items-start gap-3">
                          <span className="w-6 h-6 rounded-lg bg-gray-100 text-red-700 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5 border border-gray-200">
                            {iIdx + 1}
                          </span>
                          <span>{formatInlineText(item)}</span>
                        </li>
                      ))}
                    </ol>
                  );

                case 'checklist':
                  return (
                    <div key={idx} className="bg-gray-50 border border-gray-200 rounded-2xl p-5 my-6 space-y-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                          <CheckSquare className="w-4 h-4 text-red-600" /> Başlangıç Kontrol Listesi
                        </span>
                        <span className="text-xs text-gray-500">İlerlemek için kutucuklara tıklayabilirsiniz</span>
                      </div>
                      {block.checkItems?.map((cItem, cIdx) => {
                        const itemId = `check-${currentTab.id}-${idx}-${cIdx}`;
                        const isChecked = checkedItems[itemId] ?? cItem.checked;
                        return (
                          <label
                            key={cIdx}
                            className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition-all ${
                              isChecked
                                ? 'bg-green-50/70 border-green-200 text-gray-800'
                                : 'bg-white border-gray-200 text-gray-700 hover:border-red-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={event => {
                                const { checked } = event.currentTarget;
                                setCheckedItems(prev => ({ ...prev, [itemId]: checked }));
                              }}
                              className="mt-0.5 size-5 shrink-0 accent-red-700"
                            />
                            <span className={`text-sm ${isChecked ? 'line-through text-gray-500' : ''}`}>
                              {formatInlineText(cItem.text)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  );

                case 'faq': {
                  const faqId = `faq-${currentTab.id}-${idx}`;
                  const isOpen = openFaqIndices[faqId] ?? false;
                  return (
                    <div
                      key={idx}
                      className="border border-gray-200 rounded-2xl overflow-hidden my-3 bg-white shadow-sm transition-all"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={faqId}
                        onClick={() => toggleFaq(faqId)}
                        className="w-full text-left p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-gray-50 transition-colors"
                      >
                        <span className="text-sm sm:text-base font-bold text-gray-900 flex items-center gap-2">
                          <HelpCircle className="w-4 h-4 text-red-600 shrink-0" />
                          {block.faqQuestion}
                        </span>
                        <div className="p-1 rounded-lg bg-gray-100 text-gray-600 shrink-0">
                          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </button>
                      <div hidden={!isOpen} id={faqId} className="px-5 pb-5 pt-1 text-sm text-gray-700 border-t border-gray-100 bg-slate-50/60 leading-relaxed">
                        {formatInlineText(block.faqAnswer || '')}
                      </div>
                    </div>
                  );
                }

                default:
                  return null;
              }
            })}
          </div>

          {/* Previous & Next Tab Navigation Footer */}
          <div className="bg-gray-50 border-t border-gray-200 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            {prevTab ? (
              <Button
                variant="outline"
                onClick={() => handleSelectTab(prevTab.id)}
                className="w-full sm:w-auto flex items-center justify-center gap-2 border-gray-300 text-gray-700 hover:bg-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Önceki: <strong>{prevTab.title}</strong></span>
              </Button>
            ) : (
              <div></div>
            )}

            {nextTab ? (
              <Button
                variant="primary"
                onClick={() => handleSelectTab(nextTab.id)}
                className="w-full sm:w-auto flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white font-bold"
              >
                <span>Sonraki: <strong>{nextTab.title}</strong></span>
                <ChevronRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={() => navigate(user ? '/dashboard' : '/auth/register')}
                className="w-full sm:w-auto flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 text-white font-bold"
              >
                <span>{user ? 'Ana sayfaya dön' : 'Hesap oluştur'}</span>
              </Button>
            )}
          </div>
        </article>
        <nav aria-label="E4N bağlantıları" className="flex flex-wrap gap-x-6 text-sm font-medium text-red-800">
          <Link className="inline-flex min-h-11 items-center underline" to="/kapali-gruplar">Grupları keşfet</Link>
          <Link className="inline-flex min-h-11 items-center underline" to="/uyelik">Üyelik paketleri</Link>
        </nav>
      </div>
    </div>
  );
}

export default MemberHandbook;
