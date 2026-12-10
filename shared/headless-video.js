export function supportedVideo(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname;
  const youtubeId = host === 'youtu.be'
    ? url.pathname.slice(1) : ['youtube.com', 'www.youtube.com', 'www.youtube-nocookie.com'].includes(host)
      ? url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)$/)?.[1] : null;
  if (youtubeId && /^[\w-]{11}$/.test(youtubeId)) {
    return {
      url: `https://www.youtube.com/watch?v=${youtubeId}`,
      playback: { type: 'youtube', src: `https://www.youtube.com/embed/${youtubeId}` },
    };
  }
  if (!/\.(mp4|webm|ogv)$/i.test(url.pathname) || url.search || url.hash) return null;
  return { url: url.href, playback: { type: 'video', src: url.href } };
}
