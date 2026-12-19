"use client";

import React, { useEffect, useState, useRef } from "react";
import {
  adminPanelConfig,
  type StaffPanelConfig,
} from "@/lib/admin/staff-panel-config";
import { Plus, Trash2, RefreshCw, ExternalLink, X, Loader2 } from "lucide-react";
import { Instagram } from "@/components/icons/instagram";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminPageBody, AdminPageHeader } from "@/components/admin/admin-shell";
import { adminFetch } from "@/lib/utils/admin-fetch";
import { logger } from "@/lib/utils/logger";
import { useAutoToast } from "@/lib/hooks/useAutoToast";
import { AdminStatusBanner } from "@/components/admin/ui-feedback";
import { validateInstagramPostUrl } from "@/lib/utils/safe-url";
import { useConfirm } from "@/components/staff/confirm-dialog";

interface InstaPost {
  id: string;
  url: string;
  caption?: string;
  thumbnail_url?: string;
  media_type?: string;
  sort_order: number;
  is_visible: boolean;
  created_at: string;
}

export default function AdminInstagramPage({
  panelConfig = adminPanelConfig,
}: {
  panelConfig?: StaffPanelConfig;
}) {
  const confirmAction = useConfirm();
  const homePath = panelConfig.panelBase;
  const [posts, setPosts] = useState<InstaPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [newUrl, setNewUrl] = useState("");
  const [newCaption, setNewCaption] = useState("");
  const [adding, setAdding] = useState(false);
  const { error, setError, success, setSuccess } = useAutoToast();
  const [showForm, setShowForm] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchPosts = async () => {
    // Abort previous request if it's still pending
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Create new abort controller for this fetch
    abortControllerRef.current = new AbortController();
    setLoading(true);
    try {
      const res = await adminFetch("/api/instagram", { signal: abortControllerRef.current.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) setPosts(data.data || []);
    } catch (err) {
      // Ignore abort errors
      if (err instanceof Error && err.name === "AbortError") return;
      logger.error("Failed to fetch posts:", err);
      setError("Failed to load Instagram posts");
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchPosts();
    return () => {
      // Abort fetch on unmount
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const handleAdd = async () => {
    if (!newUrl.trim()) {
      setError("Please enter an Instagram URL.");
      return;
    }
    if (!validateInstagramPostUrl(newUrl.trim())) {
      setError("Please enter a valid Instagram URL (e.g., https://www.instagram.com/p/...).");
      return;
    }

    setAdding(true);
    try {
      const res = await adminFetch("/api/instagram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: newUrl.trim(), caption: newCaption.trim() || null }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        setNewUrl("");
        setNewCaption("");
        setShowForm(false);
        setSuccess("Post added successfully!");
        fetchPosts();
      } else {
        setError(data.error || "Failed to add post");
      }
    } catch {
      setError("Network error — could not add post");
    }
    setAdding(false);
  };

  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  /** Instagram thumbnail links expire after a while; fetch a fresh one for this post. */
  const handleRefreshThumbnail = async (id: string) => {
    setRefreshingId(id);
    try {
      const res = await adminFetch("/api/instagram", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.data?.thumbnail_url) {
        setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, thumbnail_url: data.data.thumbnail_url } : p)));
        setSuccess("Thumbnail refreshed.");
      } else {
        setError(data?.error || "Instagram did not return a thumbnail. Try again later.");
      }
    } catch {
      setError("Network error — could not refresh the thumbnail");
    }
    setRefreshingId(null);
  };

  const handleDelete = async (id: string) => {
    const post = posts.find(p => p.id === id);
    if (
      !(await confirmAction({
        title: "Remove this Instagram post from the feed?",
        description: post ? `${post.caption ? `${post.caption} — ` : ""}${post.url}` : undefined,
        confirmLabel: "Remove",
        tone: "danger",
      }))
    )
      return;
    try {
      const res = await adminFetch(`/api/instagram?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.success) {
        setSuccess("Post deleted successfully!");
        fetchPosts();
      } else {
        setError(data.error || "Failed to delete post");
      }
    } catch (err) {
      setError(`Failed to delete post: ${err instanceof Error ? err.message : "Network error"}`);
    }
  };

  return (
    <>
      <AdminPageHeader
        backHref={homePath}
        title="Instagram Feed"
        subtitle="Manage the Instagram posts shown on your blog page."
      />

      <AdminPageBody>
        {error ? <AdminStatusBanner type="error" message={error} onDismiss={() => setError(null)} /> : null}
        {success ? <AdminStatusBanner type="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

        <div className="flex items-center justify-between mb-6">
          <p className="text-sm text-ink-dim">{posts.length} post{posts.length !== 1 ? "s" : ""} in feed</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={fetchPosts} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <Button size="sm" onClick={() => setShowForm(!showForm)} className="bg-gradient-to-r from-pink-500 via-violet-500 to-indigo-500 text-white hover:opacity-90">
              <Plus className="h-3.5 w-3.5 mr-1" /> Add Post
            </Button>
          </div>
        </div>

        {/* Add Post Form */}
        {showForm && (
          <Card className="mb-6 border-violet-200">
            <div className="p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-ink flex items-center gap-2">
                  <Instagram className="h-5 w-5 text-pink-500" />
                  Add Instagram Post
                </h3>
                <button onClick={() => setShowForm(false)} aria-label="Close add post form" className="text-ink-dim hover:text-ink-muted">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-ink-muted mb-1">
                    Instagram Post or Reel URL <span className="text-red-600">*</span>
                  </label>
                  <Input
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="https://www.instagram.com/p/ABC123/ or https://www.instagram.com/reel/ABC123/"
                  />
                  <p className="text-xs text-ink-dim mt-1">
                    Copy the link from any Instagram post or reel. Supports posts, reels, and carousel posts.
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-muted mb-1">Caption (optional)</label>
                  <Input
                    value={newCaption}
                    onChange={(e) => setNewCaption(e.target.value)}
                    placeholder="Optional note for your reference"
                  />
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-3">
                <Button variant="outline" onClick={() => { setShowForm(false); setNewUrl(""); setNewCaption(""); }}>
                  Cancel
                </Button>
                <Button
                  onClick={handleAdd}
                  disabled={adding}
                  className="bg-gradient-to-r from-pink-500 via-violet-500 to-indigo-500 text-white hover:opacity-90"
                >
                  {adding ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Adding...</> : "Add to Feed"}
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Posts Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="p-6 animate-pulse">
                <div className="h-4 bg-fill-strong rounded w-3/4 mb-3" />
                <div className="h-3 bg-fill-strong rounded w-1/2" />
              </Card>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <Card className="p-12 text-center">
            <Instagram className="mx-auto h-12 w-12 text-gray-300 mb-4" />
            <h3 className="text-lg font-semibold text-ink mb-2">No Posts Yet</h3>
            <p className="text-sm text-ink-dim mb-4">
              Add Instagram post or reel URLs to show them on your blog page.
            </p>
            <Button onClick={() => setShowForm(true)} className="bg-gradient-to-r from-pink-500 via-violet-500 to-indigo-500 text-white hover:opacity-90">
              <Plus className="h-4 w-4 mr-1" /> Add Your First Post
            </Button>
          </Card>
        ) : (
          <div className="space-y-3">
            {posts.map((post, index) => (
              <Card key={post.id} className="p-4 flex items-center gap-4 hover:shadow-md transition-shadow">
                {post.thumbnail_url ? (
                  <div className="relative h-14 w-14 rounded-lg overflow-hidden shrink-0 bg-fill">
                    <img key={post.thumbnail_url} src={post.thumbnail_url} alt={`Instagram post ${index + 1}`} loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.visibility = "hidden"; e.currentTarget.parentElement?.setAttribute("title", "Thumbnail expired: press the refresh button"); }} />
                    {post.media_type === "video" && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <span className="text-white text-xs font-bold">▶</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-gradient-to-r from-pink-100 via-violet-100 to-indigo-100 text-sm font-bold text-violet-600 shrink-0">
                    {index + 1}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <a
                    href={validateInstagramPostUrl(post.url) ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={post.url}
                    className="text-sm text-violet-600 hover:text-violet-800 font-medium truncate block"
                  >
                    {post.url}
                    <ExternalLink className="inline h-3 w-3 ml-1" />
                  </a>
                  {post.caption && (
                    <p className="text-xs text-ink-dim mt-0.5 truncate">{post.caption}</p>
                  )}
                  <p className="text-xs text-ink-dim mt-0.5">
                    Added {new Date(post.created_at).toLocaleDateString()}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => handleRefreshThumbnail(post.id)}
                  disabled={refreshingId === post.id}
                  aria-label={`Refresh thumbnail for post ${index + 1}`}
                  title="Refresh thumbnail"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingId === post.id ? "animate-spin" : ""}`} />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-red-600 hover:text-red-700 shrink-0"
                  onClick={() => handleDelete(post.id)}
                  aria-label={`Delete post ${index + 1}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </Card>
            ))}
          </div>
        )}
      </AdminPageBody>
    </>
  );
}
