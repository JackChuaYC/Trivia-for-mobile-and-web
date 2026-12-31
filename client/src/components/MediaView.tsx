import type { QuestionType } from "@jackpardy/shared";
import { resolveMedia } from "../media.js";

/**
 * Renders question media. Embeds streaming links (YouTube/Vimeo/SoundCloud/Spotify)
 * in an <iframe>; otherwise uses a native img/audio/video for direct files + uploads.
 */
export function MediaView({
  mediaUrl,
  type,
  maxHeight = 360,
}: {
  mediaUrl: string;
  type: QuestionType;
  maxHeight?: number;
}) {
  const media = resolveMedia(mediaUrl);

  if (media.kind === "embed") {
    // Audio embeds (SoundCloud/Spotify) are short; video embeds get a 16:9 box.
    const isAudio = type === "audio";
    return (
      <div
        style={{
          width: "100%",
          maxWidth: 640,
          aspectRatio: isAudio ? undefined : "16 / 9",
          height: isAudio ? 160 : undefined,
        }}
      >
        <iframe
          src={media.src}
          title="media"
          style={{ width: "100%", height: "100%", border: 0, borderRadius: 12 }}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }

  if (type === "image") {
    return <img src={media.src} alt="" style={{ maxWidth: "100%", maxHeight, borderRadius: 12 }} />;
  }
  if (type === "audio") {
    return <audio src={media.src} controls style={{ width: "100%", maxWidth: 480 }} />;
  }
  if (type === "video") {
    return (
      <video src={media.src} controls style={{ maxWidth: "100%", maxHeight, borderRadius: 12 }} />
    );
  }
  return null;
}
