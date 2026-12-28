// E4N yalnız İstanbul, Ankara ve İzmir'de hizmet verir. Aday şehir alanına il ya da ilçe yazabiliyor.
const districts = {
  'İstanbul': 'Adalar,Arnavutköy,Ataşehir,Avcılar,Bağcılar,Bahçelievler,Bakırköy,Başakşehir,Bayrampaşa,Beşiktaş,Beykoz,Beylikdüzü,Beyoğlu,Büyükçekmece,Çatalca,Çekmeköy,Esenler,Esenyurt,Eyüpsultan,Eyüp,Fatih,Gaziosmanpaşa,Güngören,Kadıköy,Kağıthane,Kartal,Küçükçekmece,Maltepe,Pendik,Sancaktepe,Sarıyer,Silivri,Sultanbeyli,Sultangazi,Şile,Şişli,Tuzla,Ümraniye,Üsküdar,Zeytinburnu',
  'Ankara': 'Akyurt,Altındağ,Ayaş,Bala,Beypazarı,Çamlıdere,Çankaya,Çubuk,Elmadağ,Etimesgut,Evren,Gölbaşı,Güdül,Haymana,Kahramankazan,Kazan,Kalecik,Keçiören,Kızılcahamam,Mamak,Nallıhan,Polatlı,Pursaklar,Sincan,Şereflikoçhisar,Yenimahalle',
  'İzmir': 'Aliağa,Balçova,Bayındır,Bayraklı,Bergama,Beydağ,Bornova,Buca,Çeşme,Çiğli,Dikili,Foça,Gaziemir,Güzelbahçe,Karabağlar,Karaburun,Karşıyaka,Kemalpaşa,Kınık,Kiraz,Konak,Menderes,Menemen,Narlıdere,Ödemiş,Seferihisar,Selçuk,Tire,Torbalı,Urla',
};
const otherProvinces = 'Adana,Adıyaman,Afyonkarahisar,Afyon,Ağrı,Aksaray,Amasya,Antalya,Ardahan,Artvin,Aydın,Balıkesir,Bartın,Batman,Bayburt,Bilecik,Bingöl,Bitlis,Bolu,Burdur,Bursa,Çanakkale,Çankırı,Çorum,Denizli,Diyarbakır,Düzce,Edirne,Elazığ,Erzincan,Erzurum,Eskişehir,Gaziantep,Antep,Giresun,Gümüşhane,Hakkari,Hatay,Iğdır,Isparta,Kahramanmaraş,Maraş,Karabük,Karaman,Kars,Kastamonu,Kayseri,Kilis,Kırıkkale,Kırklareli,Kırşehir,Kocaeli,İzmit,Konya,Kütahya,Malatya,Manisa,Mardin,Mersin,İçel,Muğla,Muş,Nevşehir,Niğde,Ordu,Osmaniye,Rize,Sakarya,Adapazarı,Samsun,Siirt,Sinop,Sivas,Şanlıurfa,Urfa,Şırnak,Tekirdağ,Tokat,Trabzon,Tunceli,Uşak,Van,Yalova,Yozgat,Zonguldak';

export const plain = value => String(value ?? '').replace(/[ıİ]/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const provinceNames = new Map([['istanbul', 'İstanbul'], ['ist', 'İstanbul'], ['ankara', 'Ankara'], ['izmir', 'İzmir']]);
const others = new Set(otherProvinces.split(',').map(plain));
const districtNames = new Map(Object.entries(districts).flatMap(([province, list]) =>
  list.split(',').map(name => [plain(name), province])));

function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)
    || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** IN: hizmet alanı, OUT: başka il, CHECK: boş veya tanınmayan yazım. */
export function serviceArea(city) {
  const words = plain(city).split(/[^a-z]+/).filter(Boolean).slice(0, 12);
  if (!words.length) return { area: 'CHECK', province: null };
  // "Büyük Çekmece" gibi ayrı yazımlar için komşu sözcükler birleşik de denenir.
  const names = words.flatMap((word, i) => [word, word + (words[i + 1] ?? ''), word + (words[i + 1] ?? '') + (words[i + 2] ?? '')]);
  const exact = map => names.map(name => map.get(name)).find(Boolean);
  const inside = province => ({ area: 'IN', province });
  const province = exact(provinceNames);
  if (province) return inside(province);
  if (names.some(name => others.has(name))) return { area: 'OUT', province: null };
  const district = exact(districtNames);
  if (district) return inside(district);
  const close = map => [...map].find(([known]) => known.length >= 6 && names.some(name => oneEditApart(name, known)))?.[1];
  if ([...others].some(known => known.length >= 6 && names.some(name => oneEditApart(name, known)))) return { area: 'OUT', province: null };
  const typo = close(provinceNames) ?? close(districtNames);
  return typo ? inside(typo) : { area: 'CHECK', province: null };
}

const metaSources = new Set(['meta_ads', 'meta_import']);

/** Şehir yalnız Meta başvurularında zorunlu; diğer kaynaklarda boşsa kural uygulanmaz. */
export function leadArea(lead) {
  const city = lead.form_data?.city;
  const found = serviceArea(city);
  const area = lead.area_override ?? (metaSources.has(lead.source) || (city && found.area !== 'CHECK') ? found.area : 'IN');
  return { area, province: found.province };
}
