import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { IntroCalendar } from '../components/IntroCalendar';
import { Logo } from '../shared/Logo';

/** WhatsApp mesajındaki bağlantının açtığı sayfa: video, kısa bilgi ve takvim. */
export function IntroBookingPage() {
  const { token = '' } = useParams();
  const [name, setName] = useState('');

  return <div className="min-h-screen bg-e4n-black text-e4n-white">
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Logo variant="icon" className="justify-start" />
      <h1 className="mt-8 font-display text-3xl font-black tracking-tight sm:text-5xl">{name ? `Merhaba ${name}, tanışalım.` : 'Tanışma görüşmesi'}</h1>
      <p className="mt-4 max-w-xl text-e4n-muted">E4N, her meslekten tek temsilcinin yer aldığı kapalı iş gruplarından oluşur. Videoyu izleyin, size uygun günü ve saati seçin. Ayrıntıları Google Meet görüşmesinde anlatalım.</p>
      <iframe className="mt-6 aspect-video w-full rounded-lg border-0" title="E4N tanıtım videosu"
        src="https://www.youtube-nocookie.com/embed/YxytUnNFJJE" allowFullScreen />
      <section className="mt-6 rounded-lg border border-e4n-border bg-e4n-surface p-5 sm:p-8" aria-labelledby="gorusme-saati">
        <h2 id="gorusme-saati" className="mb-5 text-xl font-bold tracking-tight">Görüşme günü ve saati</h2>
        <IntroCalendar token={token} onLoad={page => setName(page.firstName)} />
      </section>
    </main>
  </div>;
}
