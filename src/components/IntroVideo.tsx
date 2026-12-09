import { ExternalLink } from "lucide-react";

/** A player address for the video hosts applicants use; null when it can only be opened as a link. */
function embed(url: string): string | null {
  let m = url.match(/loom\.com\/(?:share|embed)\/([a-f0-9]{16,})/i);
  if (m) return `https://www.loom.com/embed/${m[1]}?hideEmbedTopBar=true`;
  m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
  if (m) return `https://www.youtube.com/embed/${m[1]}`;
  m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
  return null;
}

export function IntroVideo({ url }: { url: string }) {
  const src = embed(url);
  return (
    <div>
      {src && (
        <div className="aspect-video overflow-hidden rounded-xl bg-black">
          <iframe src={src} title="Intro video" allow="fullscreen; picture-in-picture" allowFullScreen className="h-full w-full border-0" />
        </div>
      )}
      <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-violet-700 hover:underline dark:text-violet-300">
        <ExternalLink size={14} />{src ? "Open the video in a new tab" : "Open the intro video (this host can't be played here)"}
      </a>
    </div>
  );
}

