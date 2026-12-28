import { readGroupCapacity } from './group-capacity.js';
import { plain } from './service-area.js';

const key = value => plain(value).replace(/\s+/g, ' ').trim();

/** Aktif gruplarda mesleğin koltuğu boş mu? Kural üyelik teklifiyle aynı: grupta her meslekten tek üye. */
export async function readSeats(db) {
  const { rows: groups } = await db.query("SELECT id,name FROM groups WHERE status='ACTIVE' ORDER BY name");
  const capacity = new Map((await readGroupCapacity(db)).map(row => [row.id, row.available_seats]));
  const { rows: members } = await db.query(`SELECT gm.group_id,u.name,btrim(u.profession) AS profession FROM group_members gm JOIN users u ON u.id=gm.user_id
    WHERE gm.status='ACTIVE' AND btrim(coalesce(u.profession,''))<>''`);
  // Ödemesi süren veya alınmış ama üyeliği henüz açılmamış teklifler koltuğu tutar.
  const { rows: held } = await db.query(`SELECT DISTINCT o.id,o.group_id,o.profession FROM payment_transactions p JOIN membership_offers o ON o.id=p.membership_offer_id
    WHERE o.group_id IS NOT NULL AND o.activation_status IS DISTINCT FROM 'NEW_MEMBER' AND (p.status IN ('SUCCESS','PAID') OR
      (p.status='PENDING' AND (p.initiation_state<>'NOT_SENT' OR (o.expires_at>now() AND o.revoked_at IS NULL))))`);
  const { rows: catalog } = await db.query("SELECT name FROM professions WHERE status IS DISTINCT FROM 'PENDING' ORDER BY name");
  const known = new Set([...catalog.map(row => row.name), ...members.map(row => row.profession)].map(key));
  const names = [...new Map([...catalog.map(row => row.name), ...members.map(row => row.profession)].map(name => [key(name), name])).values()]
    .sort((a, b) => a.localeCompare(b, 'tr'));

  const seatsFor = profession => {
    const wanted = key(profession);
    if (!wanted || !known.has(wanted)) return null; // "Hizmet sektörü" gibi genel yanıtlarla koltuk bakılamaz.
    return groups.map(group => {
      const own = members.filter(member => member.group_id === group.id);
      const holder = own.find(member => key(member.profession) === wanted);
      const waiting = held.filter(offer => offer.group_id === group.id);
      const similar = own.filter(member => { const other = key(member.profession); return other !== wanted && Math.min(other.length, wanted.length) >= 4 && (other.includes(wanted) || wanted.includes(other)); });
      const state = holder ? 'TAKEN' : waiting.some(offer => key(offer.profession) === wanted) ? 'HELD'
        : (capacity.get(group.id) ?? 0) - waiting.length <= 0 ? 'FULL' : 'OPEN';
      return { id: group.id, name: group.name, state, holder: holder?.name ?? null, similar: similar.map(member => member.name + ' (' + member.profession + ')') };
    });
  };
  return { names, seatsFor };
}
