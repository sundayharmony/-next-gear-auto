import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/supabase";
import { verifyAdminOrManager } from "@/lib/auth/admin-check";
import { logger } from "@/lib/utils/logger";
import { decodeHtmlEntities } from "@/lib/utils/validation";
import {
  fetchInstagramOgHtml,
  validateInstagramPostUrl,
} from "@/lib/utils/safe-url";
import { readJsonObject, invalidJsonResponse } from "@/lib/utils/read-json-body";

async function fetchThumbnail(postUrl: string): Promise<{
  thumbnail_url: string | null;
  title: string | null;
  media_type: string;
}> {
  const media_type = postUrl.includes("/reel") ? "video" : "image";
  try {
    const html = await fetchInstagramOgHtml(postUrl);
    if (!html) return { thumbnail_url: null, title: null, media_type };

    const ogImageMatch = html.match(/property="og:image"\s+content="([^"]+)"/);
    let thumbnail_url: string | null = null;
    if (ogImageMatch?.[1]) {
      thumbnail_url = decodeHtmlEntities(ogImageMatch[1]);
    }

    const ogTitleMatch = html.match(/property="og:title"\s+content="([^"]+)"/);
    const title = ogTitleMatch?.[1] ? decodeHtmlEntities(ogTitleMatch[1]) : null;

    return { thumbnail_url, title, media_type };
  } catch (err) {
    logger.error("Instagram thumbnail fetch failed:", err);
    return { thumbnail_url: null, title: null, media_type };
  }
}

// GET: Return all Instagram posts (public)
export async function GET() {
  const supabase = getServiceSupabase();
  try {
    const { data, error } = await supabase
      .from("instagram_posts")
      .select("*")
      .eq("is_visible", true)
      .order("sort_order", { ascending: true })
      .limit(500);

    if (error) {
      logger.error("Instagram posts fetch error:", error);
      return NextResponse.json({ data: [], success: true });
    }

    return NextResponse.json({ data: data || [], success: true });
  } catch {
    return NextResponse.json({ data: [], success: true });
  }
}

// POST: Add a new Instagram post URL (staff only)
export async function POST(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();
  try {
    const body = await readJsonObject(req);
    if (!body) return invalidJsonResponse();
    const { url, caption } = body;

    const normalizedUrl = typeof url === "string" ? validateInstagramPostUrl(url) : null;
    if (!normalizedUrl) {
      return NextResponse.json(
        { success: false, error: "A valid Instagram post or reel URL is required" },
        { status: 400 }
      );
    }

    const meta = await fetchThumbnail(normalizedUrl);

    const { data: existing } = await supabase
      .from("instagram_posts")
      .select("sort_order")
      .order("sort_order", { ascending: false })
      .limit(1);

    const nextOrder = (existing?.[0]?.sort_order ?? 0) + 1;

    const id = `ig_${crypto.randomUUID()}`;
    const { error } = await supabase.from("instagram_posts").insert({
      id,
      url: normalizedUrl,
      caption: caption?.trim() || meta.title || null,
      thumbnail_url: meta.thumbnail_url,
      media_type: meta.media_type,
      sort_order: nextOrder,
      is_visible: true,
    });

    if (error) {
      logger.error("Instagram post insert error:", error);
      return NextResponse.json(
        { success: false, error: "Failed to add post" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: { id, thumbnail_url: meta.thumbnail_url },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request" },
      { status: 400 }
    );
  }
}

// PATCH: Refresh thumbnail for a post (staff only)
export async function PATCH(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();
  try {
    const body = await readJsonObject(req);
    if (!body) return invalidJsonResponse();
    const { id } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "id is required" },
        { status: 400 }
      );
    }

    const { data: post } = await supabase
      .from("instagram_posts")
      .select("url")
      .eq("id", id)
      .maybeSingle();

    if (!post) {
      return NextResponse.json(
        { success: false, error: "Post not found" },
        { status: 404 }
      );
    }

    const normalizedUrl = validateInstagramPostUrl(post.url);
    if (!normalizedUrl) {
      return NextResponse.json(
        { success: false, error: "Stored URL is not a valid Instagram post link" },
        { status: 400 }
      );
    }

    const meta = await fetchThumbnail(normalizedUrl);
    if (meta.thumbnail_url) {
      await supabase
        .from("instagram_posts")
        .update({
          thumbnail_url: meta.thumbnail_url,
          media_type: meta.media_type,
        })
        .eq("id", id);
    }

    return NextResponse.json({
      success: true,
      data: { thumbnail_url: meta.thumbnail_url },
    });
  } catch {
    return NextResponse.json(
      { success: false, error: "Failed to refresh" },
      { status: 400 }
    );
  }
}

// DELETE: Remove an Instagram post (staff only)
export async function DELETE(req: NextRequest) {
  const auth = await verifyAdminOrManager(req);
  if (!auth.authorized) return auth.response;

  const supabase = getServiceSupabase();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json(
      { success: false, error: "id is required" },
      { status: 400 }
    );
  }

  try {
    const { error } = await supabase.from("instagram_posts").delete().eq("id", id);

    if (error) {
      logger.error("Instagram post delete error:", error);
      return NextResponse.json(
        { success: false, error: "Failed to delete post" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { success: false, error: "Failed to delete post" },
      { status: 400 }
    );
  }
}
