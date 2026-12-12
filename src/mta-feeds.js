// The MTA feeds the relay serves: feed name -> upstream path, content type, seconds a response
// may be reused. Shared by api/mta.js (Vercel, dev server) and cf/worker.js (Cloudflare).
// Trip feeds: ttl is only the fallback. The relays keep a copy until just after the MTA's next
// 10 s publish (freshUntil in src/feed-bundle.js).
const trips = (name) => ({ path: 'nyct-v2%2F' + name, type: 'application/x-protobuf', ttl: 5, trips: true });

export const FEEDS = {
  gtfs: trips('gtfs'),
  'gtfs-ace': trips('gtfs-ace'),
  'gtfs-bdfm': trips('gtfs-bdfm'),
  'gtfs-g': trips('gtfs-g'),
  'gtfs-jz': trips('gtfs-jz'),
  'gtfs-nqrw': trips('gtfs-nqrw'),
  'gtfs-l': trips('gtfs-l'),
  alerts: { path: 'camsys%2Fsubway-alerts', type: 'application/x-protobuf', ttl: 20 },
  ene: { path: 'nyct%2Fnyct_ene.json', type: 'application/json', ttl: 60 },
};
