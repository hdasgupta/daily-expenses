import React, { useEffect, useState } from "react";
import { ExternalLink, Play, RefreshCw } from "lucide-react";
import { api, showToast } from "../lib/api";

export default function RecipeYouTubeVideo({ recipeName }) {
  const [ytLoading, setYtLoading] = useState(false);
  const [ytUnmatching, setYtUnmatching] = useState(false);
  const [ytResult, setYtResult] = useState(null);

  useEffect(() => {
    const cleanName = String(recipeName || "").trim();
    if (!cleanName) {
      setYtResult(null);
      setYtLoading(false);
      return undefined;
    }

    let active = true;
    setYtLoading(true);
    setYtResult(null);
    api(`/recipes/youtube-search?recipeName=${encodeURIComponent(cleanName)}`, {
      loadingMessage: "Searching YouTube for recipe video…",
    })
      .then((data) => {
        if (active) setYtResult(data || null);
      })
      .catch(() => {
        if (active) {
          setYtResult({
            recipeName: cleanName,
            video: null,
            alternatives: [],
            searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(
              `${cleanName} bengali recipe`,
            )}`,
          });
        }
      })
      .finally(() => {
        if (active) setYtLoading(false);
      });

    return () => {
      active = false;
    };
  }, [recipeName]);

  const handleMarkUnmatching = async () => {
    const cleanName = String(recipeName || "").trim();
    const videoId = String(ytResult?.video?.videoId || "").trim();
    if (!cleanName || !videoId || ytUnmatching) return;

    setYtUnmatching(true);
    try {
      const next = await api("/recipes/youtube-unmatch", {
        method: "POST",
        body: JSON.stringify({ recipeName: cleanName, videoId }),
        loadingMessage: "Finding a different YouTube video…",
      });
      setYtResult(next || null);
      if (!next?.video) {
        showToast("No more matching videos found. Use the YouTube search link below.", "info");
      }
    } catch (err) {
      showToast(err?.message || "Failed to search for a new video.", "error");
    } finally {
      setYtUnmatching(false);
    }
  };

  if (!String(recipeName || "").trim()) return null;

  return (
    <>
      <h3>Recipe Video (YouTube)</h3>
      <div className="diet-youtube-section">
        <p className="diet-youtube-disclaimer">
          Disclaimer: The written recipe above may not match the YouTube video.
        </p>
        {ytLoading ? (
          <p className="diet-muted">
            Searching YouTube (Bengali → Hindi → English)…
          </p>
        ) : ytResult?.video ? (
          <>
            <a
              className="diet-youtube-card"
              href={ytResult.video.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {ytResult.video.thumbnail ? (
                <div className="diet-youtube-thumb">
                  <img
                    src={ytResult.video.thumbnail}
                    alt={ytResult.video.title}
                    loading="lazy"
                  />
                  <span className="diet-youtube-play" aria-hidden="true">
                    <Play size={18} fill="currentColor" />
                  </span>
                </div>
              ) : null}
              <div className="diet-youtube-info">
                <strong>{ytResult.video.title}</strong>
                <div className="diet-youtube-meta">
                  <span className="diet-youtube-lang">{ytResult.video.language}</span>
                  {ytResult.video.channel ? <span>{ytResult.video.channel}</span> : null}
                  {ytResult.video.duration ? <span>· {ytResult.video.duration}</span> : null}
                </div>
                <span className="diet-youtube-link-text">
                  {ytResult.video.url} <ExternalLink size={13} />
                </span>
              </div>
            </a>
            <div className="diet-youtube-actions">
              <button
                type="button"
                className="diet-secondary diet-youtube-unmatch-btn"
                disabled={ytUnmatching}
                onClick={handleMarkUnmatching}
                title="Mark this video as not matching the recipe and search for another video"
              >
                <RefreshCw size={14} />
                {ytUnmatching
                  ? "Searching for a new video…"
                  : "Not matching? Search new video"}
              </button>
            </div>
            {Array.isArray(ytResult.alternatives) && ytResult.alternatives.length > 0 ? (
              <div className="diet-youtube-alts">
                <span className="diet-muted">Other languages:</span>
                {ytResult.alternatives.map((alt) => (
                  <a
                    key={alt.videoId}
                    href={alt.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="diet-youtube-alt-link"
                    title={alt.title}
                  >
                    <span className="diet-youtube-lang">{alt.language}</span>
                    <span>{alt.title}</span>
                    <ExternalLink size={12} />
                  </a>
                ))}
              </div>
            ) : null}
          </>
        ) : ytResult?.searchUrl ? (
          <a
            className="diet-youtube-fallback"
            href={ytResult.searchUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Search &ldquo;{recipeName}&rdquo; recipe on YouTube <ExternalLink size={14} />
          </a>
        ) : null}
      </div>
    </>
  );
}
