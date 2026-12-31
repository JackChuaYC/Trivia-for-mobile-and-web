/**
 * Media resolution for question content.
 *
 * Some links aren't direct files — YouTube/Vimeo/SoundCloud/Spotify serve a *page*,
 * so a native <video>/<audio> tag can't play them (that's why a YouTube link got
 * "stuck"). Those need an <iframe> embed. This module detects such links and returns
 * either an embed URL (render in an iframe) or a direct src (render in img/audio/video).
 *
 * Uploaded files are stored as a server-relative "/uploads/.." path; those are direct
 * files served by the server, so we prefix them with the server origin.
 */

const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";

export type ResolvedMedia =
  | { kind: "embed"; src: string } // render in an <iframe>
  | { kind: "file"; src: string }; // render in <img>/<audio>/<video>

/** Prefix server-relative upload paths with the server origin; leave absolute URLs. */
export function toAbsolute(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${SERVER_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

/** Extract a YouTube video id from the common URL shapes. */
function youtubeId(url: string): string | null {
  const patterns = [
    /youtu\.be\/([\w-]{11})/,
    /youtube\.com\/watch\?v=([\w-]{11})/,
    /youtube\.com\/embed\/([\w-]{11})/,
    /youtube\.com\/shorts\/([\w-]{11})/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
}

/**
 * Resolve a stored mediaUrl to how it should be displayed. Returns an embed URL for
 * known streaming services, otherwise a direct file src.
 */
export function resolveMedia(mediaUrl: string): ResolvedMedia {
  const yt = youtubeId(mediaUrl);
  if (yt) return { kind: "embed", src: `https://www.youtube.com/embed/${yt}` };

  const vimeo = mediaUrl.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeo) return { kind: "embed", src: `https://player.vimeo.com/video/${vimeo[1]}` };

  if (/soundcloud\.com\//i.test(mediaUrl)) {
    return {
      kind: "embed",
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(mediaUrl)}`,
    };
  }

  const spotify = mediaUrl.match(/open\.spotify\.com\/(track|episode|playlist|album)\/([\w]+)/);
  if (spotify) {
    return { kind: "embed", src: `https://open.spotify.com/embed/${spotify[1]}/${spotify[2]}` };
  }

  // Not a known embed service — treat as a direct file (upload or direct URL).
  return { kind: "file", src: toAbsolute(mediaUrl) };
}
