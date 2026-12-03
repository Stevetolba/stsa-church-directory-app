"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Mail, Paperclip, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { RichTextEditor } from "@/components/RichTextEditor";
import { MAX_ATTACHMENTS_COUNT, MAX_ATTACHMENTS_TOTAL_BYTES } from "@/lib/validation/email";

interface Attachment {
  filename: string;
  content: string; // base64, no data: prefix
  size: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const label = "mb-1.5 block text-[12.5px] font-semibold text-[#5B7185]";
const readOnlyBox =
  "rounded-[10px] border border-[#CBD2D9] bg-[#F5F7F9] px-3.5 py-2.5 text-[14px] text-brand-navy";
const secondary =
  "flex items-center gap-2 rounded-[10px] border border-[#CBD2D9] px-5 py-2.5 text-[14px] font-semibold text-[#5B7185] disabled:opacity-60";
const primary =
  "flex items-center gap-2 rounded-[10px] bg-brand-navy px-5 py-2.5 text-[14px] font-semibold text-brand-cream disabled:opacity-60";

// ADR-0037: compose, review and send for an audience the server works out.
// Only a count of recipients is shown. Mounted only while open, so each
// opening starts blank.
export function ComposeEmailDialog({
  title,
  description,
  endpoint,
  countQuery,
  count: knownCount,
  payload,
  user,
  fromAddress,
  onClose,
}: {
  title: string;
  description: string;
  // POST sends. Pass `count` if it is already known; otherwise
  // GET `${endpoint}?${countQuery}` gives it.
  endpoint: string;
  countQuery?: string;
  count?: number;
  // Filters sent alongside the message.
  payload: Record<string, unknown>;
  user: { name: string; email: string };
  fromAddress: string;
  onClose: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  // undefined while loading, null if it couldn't be worked out.
  const [count, setCount] = useState<number | null | undefined>(knownCount);
  const [sending, setSending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (knownCount !== undefined) return;
    let cancelled = false;
    setCount(undefined);
    fetch(`${endpoint}?${countQuery}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { recipientCount: number }) => !cancelled && setCount(body.recipientCount))
      .catch(() => !cancelled && setCount(null));
    return () => {
      cancelled = true;
    };
  }, [endpoint, countQuery, knownCount]);

  async function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (attachments.length + incoming.length > MAX_ATTACHMENTS_COUNT) {
      toast.error(`You can attach up to ${MAX_ATTACHMENTS_COUNT} files.`);
      return;
    }
    const total = [...attachments, ...incoming].reduce((sum, f) => sum + f.size, 0);
    if (total > MAX_ATTACHMENTS_TOTAL_BYTES) {
      toast.error(`Attachments must total ${formatBytes(MAX_ATTACHMENTS_TOTAL_BYTES)} or less.`);
      return;
    }
    try {
      const read = await Promise.all(
        incoming.map(async (f) => ({ filename: f.name, content: await readFileAsBase64(f), size: f.size }))
      );
      setAttachments((prev) => [...prev, ...read]);
    } catch {
      toast.error("Couldn't read one of the selected files.");
    }
  }

  function review(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim()) return void toast.error("Add a subject before continuing.");
    if (!bodyHtml.trim() || bodyHtml === "<p></p>") return void toast.error("Write a message before continuing.");
    setReviewing(true);
  }

  async function send() {
    setSending(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          subject: subject.trim(),
          bodyHtml,
          attachments: attachments.map(({ filename, content }) => ({ filename, content })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data?.error as string | undefined) ?? "Failed to send email.");
      const sent = data.recipientCount as number;
      toast.success(`Email sent to ${sent} ${sent === 1 ? "person" : "people"}.`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send email.");
    } finally {
      setSending(false);
    }
  }

  const recipients =
    count === undefined
      ? "Calculating recipients…"
      : count === null
        ? "Couldn't calculate recipients"
        : count === 0
          ? "No email addresses found"
          : `${count} unique email${count === 1 ? "" : "s"} (you also get a copy)`;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{reviewing ? "Review Email" : title}</DialogTitle>
        <DialogDescription>
          {reviewing ? "Double-check the message below before sending." : description}
        </DialogDescription>

        <form onSubmit={review} className="mt-5 flex flex-col gap-4">
          <div>
            <span className={label}>From</span>
            <div className={readOnlyBox}>
              {user.name} &lt;{fromAddress}&gt;
            </div>
            <p className="mt-1 text-[12px] text-[#8A94A0]">Replies go to {user.email}.</p>
          </div>
          <div>
            <span className={label}>To (hidden from each other)</span>
            <div className={readOnlyBox}>{recipients}</div>
          </div>

          {reviewing ? (
            <>
              <div>
                <span className={label}>Subject</span>
                <div className={`${readOnlyBox} font-semibold`}>{subject}</div>
              </div>
              <div>
                <span className={label}>Message</span>
                <div
                  className="prose-sm max-w-none rounded-[10px] border border-[#CBD2D9] bg-white px-3.5 py-2.5 text-[14px] text-brand-navy"
                  // Authored by the sender in RichTextEditor, whose schema constrains the HTML.
                  dangerouslySetInnerHTML={{ __html: bodyHtml }}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="subject" className={label}>
                  Subject
                </label>
                <input
                  id="subject"
                  value={subject}
                  maxLength={200}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-[10px] border border-[#CBD2D9] bg-white px-3.5 py-2.5 text-[14px] text-brand-navy outline-none focus:border-brand-sky"
                />
              </div>
              <div>
                <span className={label}>Message</span>
                <RichTextEditor value={bodyHtml} onChange={setBodyHtml} />
              </div>
            </>
          )}

          <div className="flex flex-col gap-2">
            {attachments.map((a, index) => (
              <div
                key={`${a.filename}-${index}`}
                className="flex items-center justify-between gap-3 rounded-[10px] border border-[#CBD2D9] bg-white px-3.5 py-2 text-[13px] text-brand-navy"
              >
                <span className="truncate">
                  {a.filename} <span className="text-[#8A94A0]">({formatBytes(a.size)})</span>
                </span>
                {!reviewing && (
                  <button
                    type="button"
                    aria-label={`Remove ${a.filename}`}
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== index))}
                    className="shrink-0 rounded-md p-1 text-[#8A94A0] hover:text-brand-navy"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {!reviewing && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => addFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={attachments.length >= MAX_ATTACHMENTS_COUNT}
                  className="flex w-fit items-center gap-2 rounded-[10px] border border-dashed border-[#CBD2D9] px-3.5 py-2 text-[13px] font-semibold text-[#5B7185] disabled:opacity-40"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach files
                </button>
              </>
            )}
          </div>

          <div className="mt-2 flex items-center gap-3">
            {reviewing ? (
              // Distinct keys: otherwise the Preview button's node is reused as Send.
              <>
                <button key="send" type="button" onClick={send} disabled={sending || !count} className={primary}>
                  <Mail className="h-3.5 w-3.5" />
                  {sending ? "Sending…" : "Send"}
                </button>
                <button key="back" type="button" onClick={() => setReviewing(false)} disabled={sending} className={secondary}>
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
              </>
            ) : (
              <>
                <button key="preview" type="submit" disabled={!count} className={primary}>
                  Preview
                </button>
                <button key="cancel" type="button" onClick={onClose} className={secondary}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
