"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bold, Italic, List, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

interface CampaignBodyEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
}

function exec(command: string, value?: string) {
  document.execCommand(command, false, value);
}

export function CampaignBodyEditor({
  value,
  onChange,
  placeholder = "Write your email message…",
  className,
}: CampaignBodyEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastExternalValue = useRef(value);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value !== lastExternalValue.current && el.innerHTML !== value) {
      el.innerHTML = value;
      lastExternalValue.current = value;
    }
  }, [value]);

  const syncHtml = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    lastExternalValue.current = el.innerHTML;
    onChange(el.innerHTML);
  }, [onChange]);

  const handleFormat = (command: string) => {
    editorRef.current?.focus();
    exec(command);
    syncHtml();
  };

  // Inline link field instead of the browser's prompt/alert boxes.
  const savedRange = useRef<Range | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  const handleLink = () => {
    const sel = window.getSelection();
    const editor = editorRef.current;
    savedRange.current =
      sel && sel.rangeCount > 0 && editor && editor.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setLinkUrl("https://");
    setLinkError(null);
    setLinkOpen(true);
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (!/^https?:\/\/\S+/i.test(trimmed)) {
      setLinkError("Use a full link starting with http:// or https://");
      return;
    }
    const editor = editorRef.current;
    editor?.focus();
    const range = savedRange.current;
    const sel = window.getSelection();
    if (range && sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (!range || range.collapsed) exec("insertHTML", `<a href="${trimmed.replace(/"/g, "&quot;")}">${trimmed.replace(/</g, "&lt;")}</a>`);
    else exec("createLink", trimmed);
    syncHtml();
    setLinkOpen(false);
  };

  return (
    <div className={cn("rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900", className)}>
      <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 p-2 dark:border-gray-700">
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleFormat("bold")} aria-label="Bold">
          <Bold className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleFormat("italic")} aria-label="Italic">
          <Italic className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleFormat("insertUnorderedList")} aria-label="Bullet list">
          <List className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={handleLink} aria-label="Insert link">
          <Link2 className="h-4 w-4" />
        </Button>
      </div>
      {linkOpen && (
        <div className="flex flex-wrap items-start gap-2 border-b border-gray-200 bg-gray-50 p-2 dark:border-gray-700">
          <div className="min-w-[12rem] flex-1">
            <Input
              autoFocus
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === "Escape") {
                  setLinkOpen(false);
                }
              }}
              aria-label="Link URL"
              error={linkError ?? undefined}
              className="h-9"
            />
          </div>
          <Button type="button" size="sm" onClick={applyLink}>Add link</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setLinkOpen(false)}>Cancel</Button>
        </div>
      )}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Email body"
        data-placeholder={placeholder}
        className={cn(
          "min-h-[200px] max-h-[360px] overflow-y-auto px-4 py-3 text-sm text-gray-800 outline-none dark:text-gray-100",
          "empty:before:pointer-events-none empty:before:text-gray-400 empty:before:content-[attr(data-placeholder)]",
        )}
        onInput={syncHtml}
        onBlur={syncHtml}
      />
    </div>
  );
}
