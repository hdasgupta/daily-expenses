/**
 * @file frontend/src/components/RecipeYouTubeVideo/RecipeYouTubeVideo.jsx
 * @description Shared React UI component for Recipe You Tube Video.
 * @exports RecipeYouTubeVideo
 */

import React, { useEffect, useState } from "react";
import { ExternalLink, Play, RefreshCw, X } from "lucide-react";
import { api, showToast } from "../../lib/api";

export default function RecipeYouTubeVideo({ recipeName }) {
  const [ytLoading, setYtLoading] = useState(false);
  const [ytUnmatching, setYtUnmatching] = useState(false);
  const [ytResult, setYtResult] = useState(null);
  const [activeVideo, setActiveVideo] = useState(null);
  const [playingInline, setPlayingInline] = useState(false);

  useEffect(() => {
    const cleanName = String(recipeName || "").trim();
    setActiveVideo(null);
    setPlayingInline(false);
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

  const defaultVideo = ytResult?.video || null;
  const currentVideo = activeVideo || defaultVideo;
  const isPlayingAlternative = Boolean(
    activeVideo && defaultVideo && activeVideo.videoId !== defaultVideo.videoId,
  );
  const switchableVideos = [
    ...(defaultVideo ? [{ ...defaultVideo, isDefault: true }] : []),
    ...(Array.isArray(ytResult?.alternatives) ? ytResult.alternatives : []),
  ].filter((v) => v && v.videoId && v.videoId !== currentVideo?.videoId);

  const handleMarkUnmatching = async () => {
    const cleanName = String(recipeName || "").trim();
    const videoId = String(currentVideo?.videoId || "").trim();
    if (!cleanName || !videoId || ytUnmatching) return;

    setYtUnmatching(true);
    try {
      const next = await api("/recipes/youtube-unmatch", {
        method: "POST",
        body: JSON.stringify({ recipeName: cleanName, videoId }),
        loadingMessage: "Finding a different YouTube video…",
      });
      setActiveVideo(null);
      setPlayingInline(false);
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
          <p className="diet-muted">Searching YouTube (Bengali → Hindi → English)…</p>
        ) : currentVideo ? (
          <>
            {playingInline && currentVideo.videoId ? (
              <div className="diet-youtube-player-box">
                <div className="diet-youtube-player-wrap">
                  <iframe
                    key={currentVideo.videoId}
                    className="diet-youtube-iframe"
                    src={`https://www.youtube.com/embed/${encodeURIComponent(currentVideo.videoId)}?autoplay=1&playsinline=1&rel=0`}
                    title={currentVideo.title || recipeName}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
                <div className="diet-youtube-player-meta">
                  <div className="diet-youtube-info">
                    <strong>{currentVideo.title}</strong>
                    <div className="diet-youtube-meta">
                      <span className="diet-youtube-lang">{currentVideo.language}</span>
                      {currentVideo.channel ? <span>{currentVideo.channel}</span> : null}
                      {currentVideo.duration ? <span>· {currentVideo.duration}</span> : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="secondary diet-youtube-unmatch-btn"
                    onClick={() => setPlayingInline(false)}
                    title="Close inline video player"
                  >
                    <X size={14} />
                    Close player
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="diet-youtube-card"
                onClick={() => setPlayingInline(true)}
                title="Play video inside app"
              >
                {currentVideo.thumbnail ? (
                  <div className="diet-youtube-thumb">
                    <img src={currentVideo.thumbnail} alt={currentVideo.title} loading="lazy" />
                    <span className="diet-youtube-play" aria-hidden="true">
                      <Play size={18} fill="currentColor" />
                    </span>
                  </div>
                ) : null}
                <div className="diet-youtube-info">
                  <strong>{currentVideo.title}</strong>
                  <div className="diet-youtube-meta">
                    <span className="diet-youtube-lang">{currentVideo.language}</span>
                    {currentVideo.channel ? <span>{currentVideo.channel}</span> : null}
                    {currentVideo.duration ? <span>· {currentVideo.duration}</span> : null}
                  </div>
                  <span className="diet-youtube-link-text">Tap to play inside app</span>
                </div>
              </button>
            )}
            <div className="diet-youtube-actions">
              <button
                type="button"
                className="diet-secondary diet-youtube-unmatch-btn"
                disabled={ytUnmatching}
                onClick={handleMarkUnmatching}
                title="Mark this video as not matching the recipe and search for another video"
              >
                <RefreshCw size={14} />
                {ytUnmatching ? "Searching for a new video…" : "Not matching? Search new video"}
              </button>
              <a
                className="diet-secondary diet-youtube-unmatch-btn"
                href={currentVideo.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none" }}
              >
                <ExternalLink size={14} />
                Open in YouTube
              </a>
            </div>
            {isPlayingAlternative ? (
              <div className="diet-youtube-actions">
                <button
                  type="button"
                  className="diet-secondary diet-youtube-unmatch-btn"
                  onClick={() => {
                    setActiveVideo(null);
                    setPlayingInline(true);
                  }}
                >
                  <Play size={14} />
                  Back to default video ({defaultVideo.language})
                </button>
              </div>
            ) : null}
            {switchableVideos.length > 0 ? (
              <div className="diet-youtube-alts">
                <span className="diet-muted">Other languages:</span>
                {switchableVideos.map((alt) => (
                  <button
                    key={alt.videoId}
                    type="button"
                    className="diet-youtube-alt-link"
                    title={`Play ${alt.title} inside app`}
                    onClick={() => {
                      setActiveVideo(alt.isDefault ? null : alt);
                      setPlayingInline(true);
                    }}
                  >
                    <span className="diet-youtube-lang">
                      {alt.language}
                      {alt.isDefault ? " (Default)" : ""}
                    </span>
                    <span>{alt.title}</span>
                    <Play size={12} />
                  </button>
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
