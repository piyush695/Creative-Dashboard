"use client"

import React, { useState, useRef, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import {
  Sparkles,
  Image as ImageIcon,
  UploadCloud,
  CheckCircle2,
  X,
  Zap,
  Film,
  Download,
  Copy,
  LayoutGrid,
  Eye,
  Target,
  Lightbulb,
  ShieldCheck,
  AlertCircle,
  ChevronLeft,
  ArrowRight,
  Settings2,
  Database,
  Activity,
  Layout,
  Brain,
  ThumbsUp,
  ThumbsDown,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon,
  History,
  Save,
  Bookmark,
  Clock,
  Loader2,
  RefreshCcw,
  Pause,
  Play
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from "@/components/ui/sheet"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { EnlargedImageModal } from "./enlarged-image-modal"
import CreativeHistoryView from "./creative-history-view"
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import { StudioComposer } from "@/components/studio/studio-composer"
import { AttachmentModal } from "@/components/studio/attachment-modal"
import { TopAdsModal } from "@/components/studio/top-ads-modal"
import { StudioEmptyStage } from "@/components/studio/studio-empty-stage"
import { StudioChatThread, deriveDisplay } from "@/components/studio/studio-chat"
import { StudioImageModal, type StudioImageItem } from "@/components/studio/studio-image-modal"
import {
  kindOfFile,
  STYLE_DIRECTIVES,
  feedbackKey,
  type StudioAttachment,
  type ChatMessage,
} from "@/components/studio/studio-shared"
import { MessageSquarePlus } from "lucide-react"

interface CreativeStudioViewProps {
  onClose?: () => void
  onHistoryChange?: (isOpen: boolean) => void
  initialPrompt?: string;
  initialResult?: any;
  initialTab?: string;
  initialGenOptions?: any;
}

type ViewportMode = 'standby' | 'ad-details' | 'loading' | 'complete'
type TopAdsStep = 'aspects' | 'generate' | 'results'

// ── Cross-route session cache ────────────────────────────────────────────────
// The Studio unmounts whenever the user navigates to another section (Analytics
// → Meta/Google Ads etc.). Without this cache the in-progress chat + generation
// vanish and returning opens a blank new chat (live complaint 2026-07-13).
// Module scope survives client-side route changes; the generation's fetch
// closure also survives, and its completion writes straight into this cache so
// the finished creative is waiting when the user comes back. A full browser
// reload still starts fresh — completed creatives are always in History.
const studioSession: {
  customMessages?: ChatMessage[]
  tabStates?: any
  activeMainTab?: string
  feedbackState?: Record<string, 'like' | 'dislike' | null>
} = {}

export default function CreativeStudioView({ onClose, onHistoryChange, initialPrompt, initialResult, initialTab, initialGenOptions }: CreativeStudioViewProps) {
  const [activeMainTab, setActiveMainTab] = useState<string>(() => studioSession.activeMainTab || "custom")
  const [studioSubTab, setStudioSubTab] = useState<"image" | "video">("image")
  const [topAdsStep, setTopAdsStep] = useState<TopAdsStep>('aspects')
  const [tabStates, setTabStates] = useState<Record<string, {
    mode: ViewportMode;
    isGenerating: boolean;
    result: any;
    progress: number;
    prompt: string;
    generationOptions?: any;
  }>>(() => studioSession.tabStates || {
    custom: { mode: 'standby', isGenerating: false, result: null, progress: 0, prompt: "" },
    'top-ads': { mode: 'standby', isGenerating: false, result: null, progress: 0, prompt: "" },
    studio: { mode: 'standby', isGenerating: false, result: null, progress: 0, prompt: "" },
    'ad-library': { mode: 'standby', isGenerating: false, result: null, progress: 0, prompt: "" }
  })

  // Prepopulate if props provided (from History page Regenerate CTA)
  // Restores the exact tab and state from the original generation
  useEffect(() => {
    if (initialPrompt || initialResult) {
      // Determine the correct tab to restore (default to 'custom' if not specified)
      const targetTab = initialTab || 'custom';
      
      // Switch to the original tab where the creative was generated
      setActiveMainTab(targetTab);
      
      // Restore full state for that tab: prompt, result, mode, and generationOptions
      updateTabState(targetTab, { 
        prompt: initialPrompt || "", 
        result: initialResult || null,
        mode: initialResult ? 'complete' : 'standby',
        generationOptions: initialGenOptions || undefined,
      });
      if (initialResult) setSelectedVariantIdx(0);

      // Seed the Custom chat thread so the restored creative reads as a turn.
      if (targetTab === 'custom' && initialResult) {
        setCustomMessages([
          { id: `u-${Date.now()}`, role: 'user', text: initialPrompt || 'Creative' },
          { id: `a-${Date.now() + 1}`, role: 'assistant', result: initialResult, prompt: initialPrompt || '' },
        ]);
      }

      // For top-ads tab, jump to results step so user sees the generated creative
      if (targetTab === 'top-ads' && initialResult) {
        setTopAdsStep('results');
        if (initialResult.sourceAdIds) {
          setSelectedIds(initialResult.sourceAdIds);
        }
      }
    }
  }, [initialPrompt, initialResult, initialTab, initialGenOptions]);

  const currentTabState = tabStates[activeMainTab]
  
  const updateTabState = (tab: string, updates: Partial<typeof tabStates['custom']>) => {
    setTabStates(prev => ({
      ...prev,
      [tab]: { ...prev[tab], ...updates }
    }))
  }
  
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [base64File, setBase64File] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [copiedText, setCopiedText] = useState(false)
  const [previewImagePopup, setPreviewImagePopup] = useState<{ url: string; title: string } | null>(null)
  // Studio popup (generated-creative enlarge) — its own state so it stays
  // independent of the shared/global EnlargedImageModal above. Holds the browsable
  // list of generated creatives + the active index for Prev/Next navigation.
  const [studioImagePopup, setStudioImagePopup] = useState<{ items: StudioImageItem[]; index: number } | null>(null)

  // Open the Studio popup on a generated creative, seeded with every creative in
  // the current chat so the user can browse them with Prev/Next in one popup.
  const openCreativePopup = (message: ChatMessage) => {
    const viewable = customMessages.filter(
      (m) => m.role === "assistant" && !m.error && (deriveDisplay(m.result, 0).imageUrl || m.creativeId)
    )
    const items: StudioImageItem[] = viewable.map((m) => {
      const d = deriveDisplay(m.result, 0)
      return { url: d.imageUrl, title: d.headline, creativeId: m.creativeId }
    })
    const index = Math.max(0, viewable.findIndex((m) => m.id === message.id))
    setStudioImagePopup({ items, index })
  }
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0)
  const [feedbackState, setFeedbackState] = useState<Record<string, 'like' | 'dislike' | null>>(() => studioSession.feedbackState || {})
  const [isLearning, setIsLearning] = useState(false)

  // ── History & Previous Creatives ──
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [historyEntries, setHistoryEntries] = useState<any[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [previousCreatives, setPreviousCreatives] = useState<any[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const [regenerateConfirm, setRegenerateConfirm] = useState<{ prompt: string; result?: any; tab: string; newRequirement?: string } | null>(null)

  // ── Ad Library State ──
  const [adLibraryAds, setAdLibraryAds] = useState<any[]>([])
  const [adLibraryLoading, setAdLibraryLoading] = useState(false)
  const [adLibrarySource, setAdLibrarySource] = useState<'own' | 'competitor'>('own')
  const [adLibrarySearch, setAdLibrarySearch] = useState('')
  const [brandDNA, setBrandDNA] = useState<any>(null)
  const [brandDNALoading, setBrandDNALoading] = useState(false)
  const [knownCompetitors, setKnownCompetitors] = useState<{ name: string; pageId?: string }[]>([])
  // ── A/B test toggle: use stored ad library as reference for generation ──
  // Default ON. Flip OFF to test whether the library is helping or constraining.
  const [useStoredAds, setUseStoredAds] = useState<boolean>(true)
  // ── Direct mode: bypass brief generation + text overlay, send prompt straight to image model ──
  // Default ON for the Custom tab — gives the user full control over what the image model sees.
  const [directMode, setDirectMode] = useState<boolean>(true)
  // Premium 3D ON by default (2026-07-13 request) — the agency-grade one-shot
  // look is the house standard; users can still toggle it off per generation.
  const [premium3d, setPremium3d] = useState<boolean>(true)

  // ── Composer (chat-conversation redesign): attachments + generation options ──
  const [attachments, setAttachments] = useState<StudioAttachment[]>([])
  const [attachOpen, setAttachOpen] = useState(false)
  const [genTypes, setGenTypes] = useState<string[]>(["Image"])
  const [stylePreset, setStylePreset] = useState<string>("")
  // Top Ads picker modal (replaces navigating to the Top Ads page). Selected ads
  // become generation context for the Custom chat via the existing `selectedIds`.
  const [topAdsModalOpen, setTopAdsModalOpen] = useState(false)

  // ── Custom-tab chat thread: an accumulating conversation of user prompts and
  // assistant creative responses (user right, AI left). Built on top of the
  // existing generation pipeline — each turn is appended as a message. ──
  const [customMessages, setCustomMessages] = useState<ChatMessage[]>(() => studioSession.customMessages || [])

  // Keep the cross-route session cache in sync while mounted, and pull in any
  // generation that completed while the Studio was unmounted (the completion
  // handler writes to the cache + dispatches 'studio:session-sync').
  useEffect(() => {
    studioSession.customMessages = customMessages
    studioSession.tabStates = tabStates
    studioSession.activeMainTab = activeMainTab
    studioSession.feedbackState = feedbackState
  }, [customMessages, tabStates, activeMainTab, feedbackState])
  useEffect(() => {
    const sync = () => {
      if (studioSession.customMessages) setCustomMessages(studioSession.customMessages)
      if (studioSession.tabStates) setTabStates(studioSession.tabStates)
    }
    window.addEventListener('studio:session-sync', sync)
    return () => window.removeEventListener('studio:session-sync', sync)
  }, [])
  const [savedMsgIds, setSavedMsgIds] = useState<Set<string>>(new Set())
  // One History entry per chat session: every creative generated before "New
  // chat" shares this id, so History groups them into a single conversation.
  const [conversationId, setConversationId] = useState<string>("")
  useEffect(() => {
    setConversationId(`conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`)
  }, [])

  // Download any image (data: or remote URL) — used by the chat Export action.
  const exportImage = async (url: string, name: string) => {
    if (!url) {
      toast.info("No image to export")
      return
    }
    try {
      if (url.startsWith("data:")) {
        const a = document.createElement("a")
        a.href = url
        a.download = name
        a.click()
      } else {
        const resp = await fetch(url)
        const blob = await resp.blob()
        const blobUrl = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = blobUrl
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000)
      }
      toast.success("Creative downloaded!")
    } catch {
      window.open(url)
    }
  }

  // Save a single chat message's creative, then mark that message as saved.
  const handleSaveMessage = async (m: ChatMessage) => {
    const ok = await handleManualSave(m.result, m.prompt)
    if (ok) setSavedMsgIds((prev) => new Set(prev).add(m.id))
  }

  const addFiles = (files: FileList | File[]) => {
    Array.from(files).forEach((file) => {
      const kind = kindOfFile(file)
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const att: StudioAttachment = {
        id,
        name: file.name,
        size: file.size,
        kind,
        url: kind === "image" || kind === "video" ? URL.createObjectURL(file) : null,
        dataUrl: null,
      }
      setAttachments((prev) =>
        prev.some((a) => a.name === file.name && a.size === file.size) ? prev : [...prev, att]
      )
      // Read base64 for images (used as a visual reference) AND documents (their
      // text is extracted server-side and folded into the prompt). Videos are
      // skipped — the image model can't consume them.
      if (kind !== "video") {
        const reader = new FileReader()
        reader.onloadend = () =>
          setAttachments((cur) =>
            cur.map((a) => (a.id === id ? { ...a, dataUrl: reader.result as string } : a))
          )
        reader.readAsDataURL(file)
      }
    })
  }
  const removeAttachment = (id: string) =>
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id)
      if (target?.url) URL.revokeObjectURL(target.url)
      return prev.filter((a) => a.id !== id)
    })
  const clearAttachments = () =>
    setAttachments((prev) => {
      prev.forEach((a) => a.url && URL.revokeObjectURL(a.url))
      return []
    })
  const toggleGenType = (t: string) =>
    setGenTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))

  // Composer Generate / Refine — generates directly from the current composer
  // prompt (+ style + first image attachment). Re-generation happens inline in
  // the chat; no separate "Refine" sheet is shown. Each send appends a user
  // message to the Custom chat thread; the assistant message is appended when
  // the generation completes (see handleGenerate).
  const handleComposerGenerate = () => {
    const promptText = currentTabState.prompt.trim()
    // Every attached image (base64) becomes a generation reference. The first
    // one also feeds the legacy single-reference (non-direct) pipeline path.
    const imageRefs = attachments
      .filter((a) => a.kind === "image" && a.dataUrl)
      .map((a) => a.dataUrl as string)
    const imageRef = imageRefs[0]
    // Document attachments (PDF/DOCX/TXT/HTML) — their text is extracted on the
    // server and folded into the prompt so the file actually drives generation.
    const docFiles = attachments
      .filter((a) => (a.kind === "doc" || a.kind === "text" || a.kind === "html" || a.kind === "file") && a.dataUrl)
      .map((a) => ({ name: a.name, dataUrl: a.dataUrl as string }))
    // Allow generating from an attached image/document alone (no prompt, no Top Ads).
    if (
      activeMainTab === "custom" &&
      !promptText &&
      selectedIds.length === 0 &&
      imageRefs.length === 0 &&
      docFiles.length === 0
    ) {
      toast.error("Describe the ad, attach an image or document, or add Top Ads as context")
      return
    }
    // Only videos can't be used — everything else is consumed.
    const ignored = attachments.filter((a) => a.kind === "video").length
    if (ignored > 0) {
      toast.info(`${ignored} video attachment${ignored === 1 ? "" : "s"} ignored — the image model can't read video.`)
    }
    const directive = stylePreset && STYLE_DIRECTIVES[stylePreset] ? `\n\n${STYLE_DIRECTIVES[stylePreset]}` : ""

    // ── Follow-up EDIT anchoring ──────────────────────────────────────────────
    // A tweak request on an existing creative ("change 90 to 80") used to go
    // through the pipeline as a brand-new brief, so the whole concept changed.
    // Fix: when the chat already has a generated creative, the user attached no
    // reference of their own, and the message reads as an EDIT (not a fresh
    // concept), anchor image-to-image on the LAST generated creative and wrap
    // the prompt in a strict "change only this" directive. A reference image
    // already forces the AI image-to-image lane server-side — zero backend change.
    const lastCreativeUrl = (() => {
      if (activeMainTab !== "custom") return null
      for (let i = customMessages.length - 1; i >= 0; i--) {
        const m: any = customMessages[i]
        if (m.role !== "assistant" || !m.result) continue
        const r: any = m.result
        const v = Array.isArray(r.variants) ? r.variants.find((x: any) => x?.imageUrl) : null
        const url = v?.imageUrl || r.imageUrl
        if (typeof url === "string" && /^(https?:\/\/|data:image)/.test(url)) return url
      }
      return null
    })()
    // "new/another/different creative" always means a fresh concept — never anchor.
    const wantsFresh = /\b(new|another|one more|different|fresh|next)\b.{0,20}\b(creative|image|design|concept|ad|one)\b/i.test(promptText)
    const editIntent = /\b(change|replace|remove|swap|delete|edit|fix|correct|update|modify|adjust|tweak|recolor|recolour|instead of|make (it|the|that|this)|turn (it|the)|same (but|image|creative|design)|keep every|only change|add)\b/i.test(promptText)
    const isFollowUpEdit = !!lastCreativeUrl && imageRefs.length === 0 && !!promptText && editIntent && !wantsFresh
    const editPrompt = isFollowUpEdit
      ? `EDIT THE ATTACHED REFERENCE CREATIVE (image-to-image). Reproduce the reference EXACTLY — identical composition, layout, colors, typography, elements, lighting and style — applying ONLY this modification: ${promptText}. Change nothing else: do not add, remove, move, restyle or rephrase any other element or text.`
      : null
    if (isFollowUpEdit) {
      toast.info("Editing the previous creative — keeping its look, applying only your change.")
    }
    const effectiveImageRefs = isFollowUpEdit ? [lastCreativeUrl as string] : imageRefs
    const effectiveImageRef = isFollowUpEdit ? (lastCreativeUrl as string) : imageRef

    if (activeMainTab === "custom") {
      // Snapshot attachments + selected Top Ads onto the turn so they render
      // inline in the chat bubble (ChatGPT/Gemini style) even after we clear the
      // composer. Use base64 for image previews — object URLs get revoked below.
      const attachmentPreviews = attachments.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        previewUrl: a.kind === "image" ? a.dataUrl : null,
      }))
      const contextAdPreviews = creatives
        .filter((c) => selectedIds.includes(c.adId))
        .map((c) => ({ id: c.adId, name: c.adName || "Top ad", thumbnailUrl: c.thumbnailUrl }))
      setCustomMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          text:
            promptText ||
            (imageRefs.length > 0
              ? "Remix attached image"
              : docFiles.length > 0
                ? "Create from attached document"
                : "Regenerate"),
          contextAdCount: selectedIds.length,
          attachmentCount: imageRefs.length,
          attachments: attachmentPreviews,
          contextAds: contextAdPreviews,
        },
      ])
    }

    handleGenerate(
      isFollowUpEdit ? { editExact: true } : undefined,
      editPrompt ?? (directive ? `${currentTabState.prompt}${directive}` : undefined),
      effectiveImageRef,
      effectiveImageRefs,
      docFiles,
    )

    // Clear the prompt AND the composer attachment after submitting — the
    // reference moves into the sent message bubble (ChatGPT/Gemini behaviour) and
    // should not linger in the input box. The generation already captured it via
    // args, and the bubble snapshot keeps its base64 preview.
    if (activeMainTab === "custom") {
      updateTabState("custom", { prompt: "" })
      clearAttachments()
    }
  }

  // Apply a restored conversation into the Custom chat thread. Shared by the
  // History "View chat" flow and the sidebar "Recent" deep-link.
  const applyRestoredConversation = useCallback((convId: string | null, messages: ChatMessage[]) => {
    setActiveMainTab("custom")
    const msgs = messages || []
    setCustomMessages(msgs)
    // Restore each creative's persisted like/dislike, keyed the same way the
    // chat reads it, so the previous selection reappears per image on reopen.
    const restoredFeedback: Record<string, 'like' | 'dislike' | null> = {}
    msgs.forEach((m) => {
      if (m.role === "assistant" && (m.feedback === "like" || m.feedback === "dislike")) {
        restoredFeedback[feedbackKey(m)] = m.feedback
      }
    })
    setFeedbackState((prev) => ({ ...prev, ...restoredFeedback }))
    // Continue the SAME conversation — new creatives append to this History entry
    // (legacy single-creative rows start a fresh one).
    setConversationId(convId || `conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`)
    const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant")
    updateTabState("custom", {
      prompt: "",
      result: lastAssistant?.result || null,
      mode: lastAssistant ? "complete" : "standby",
    })
    setSelectedVariantIdx(0)
    setIsHistoryOpen(false)
    onHistoryChange?.(false)
    // Start the reopened conversation with a clean composer — each reference
    // lives in its own message bubble (the conversation record), not in the
    // input box. This matches the "clear the attachment after submit" behaviour.
    clearAttachments()
  }, [onHistoryChange])

  // New chat — reset the active tab's conversation (data persists in History DB).
  const handleNewChat = () => {
    updateTabState(activeMainTab, { prompt: "", result: null, mode: "standby", progress: 0, generationOptions: {} })
    clearAttachments()
    setSelectedVariantIdx(0)
    setSelectedIds([])
    if (activeMainTab === "custom") {
      setCustomMessages([])
      setSavedMsgIds(new Set())
      // Clear the cross-route cache too — otherwise the old chat resurrects
      // after navigating away and back.
      studioSession.customMessages = []
      // Start a brand-new conversation — subsequent creatives form a new History entry.
      setConversationId(`conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`)
    }
    if (activeMainTab === "top-ads") {
      setTopAdsStep("aspects")
      setCurrentPreviewId(null)
    }
  }
  // ── Library sync state (Phase 1: Meta Ad Library -> MongoDB) ──
  const [libraryStats, setLibraryStats] = useState<{
    totalAds: number
    activeAds: number
    ownAds: number
    competitorAds: number
    patternsExtracted: number
    lastSyncAt: string | null
    brandBreakdown: { brand: string; total: number; active: number }[]
  } | null>(null)
  const [syncRunning, setSyncRunning] = useState(false)
  const [syncSummary, setSyncSummary] = useState<{ totalNewAds: number; totalUpdatedAds: number; patternsExtracted: number; durationMs: number } | null>(null)

  const [creatives, setCreatives] = useState<any[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [currentPreviewId, setCurrentPreviewId] = useState<string | null>(null)
  const [fullData, setFullData] = useState<Record<string, any>>({})
  const [selectedAspects, setSelectedAspects] = useState<Record<string, any>>({})
  
  const [latestResults, setLatestResults] = useState<Record<string, any>>({})
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10
  
  const totalPages = Math.ceil(creatives.length / itemsPerPage)
  const displayedCreatives = creatives.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const generationInterval = useRef<NodeJS.Timeout | null>(null)
  const pausedTabsRef = useRef<Set<string>>(new Set())
  const [_, forceUpdate] = useState({})

  useEffect(() => {
    fetchCreatives()
  }, [])

  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [currentPage])

  useEffect(() => {
    setCurrentPage(1)
  }, [activeMainTab])

  // Load library stats whenever the Ad Library tab opens
  useEffect(() => {
    if (activeMainTab !== "ad-library") return
    let cancelled = false
    fetch("/api/adlibrary?action=stats")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data && !data.error) setLibraryStats(data)
      })
      .catch(() => { /* non-blocking */ })
    return () => { cancelled = true }
  }, [activeMainTab, syncSummary])

  const fetchCreatives = async () => {
    try {
      const res = await fetch("/api/studio?action=list")
      const data = await res.json()
      
      // Deduplicate creatives by adId
      const uniqueCreatives: any[] = [];
      const seen = new Set();
      (data.creatives || []).forEach((c: any) => {
        if (!seen.has(c.adId)) {
          seen.add(c.adId);
          uniqueCreatives.push(c);
        }
      });
      setCreatives(uniqueCreatives);
    } catch (err) {
      console.error("Failed to load creatives", err)
      setCreatives([])
    }
  }

  // ── Auto-save generated creative to history DB ──
  const autoSaveToHistory = async (tab: string, result: any, creativeIdParam?: string, promptParam?: string, referenceImages?: string[]) => {
    try {
      const creativeId = creativeIdParam || `creative-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const primaryVariant = (result.variants || []).find((v: any) => v.imageUrl) || {}
      await fetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: 'save-history',
          creativeId,
          // Custom-chat creatives share the session conversationId; other tabs
          // fall back to per-creative grouping (conversationId defaults server-side).
          conversationId: tab === 'custom' ? conversationId : undefined,
          tab,
          // The composer clears the prompt right after generating, so prefer the
          // prompt captured at generation time over the (now-empty) tab state.
          prompt: promptParam ?? tabStates[tab]?.prompt ?? '',
          generationOptions: tabStates[tab]?.generationOptions || {},
          result,
          imageUrl: primaryVariant.imageUrl || result.imageUrl || null,
          // Persist any uploaded reference image(s) so they stay attached to the
          // turn after a History reopen (server uploads base64 → Cloudinary).
          referenceImages: referenceImages && referenceImages.length > 0 ? referenceImages : undefined,
        })
      })
      console.log('[Studio] Creative auto-saved to history:', creativeId)
    } catch (err) {
      console.warn('[Studio] Auto-save to history failed (non-blocking):', err)
    }
  }

  // ── Fetch history from database ──
  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const res = await fetch("/api/history-lite")
      const data = await res.json()
      setHistoryEntries(data.history || [])
    } catch (err) {
      console.error("Failed to load history", err)
      toast.error("Failed to load history")
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  // ── Manual save to saved_creative collection ──
  // Returns true on success so chat messages can mark themselves saved.
  const handleManualSave = async (result: any, promptOverride?: string): Promise<boolean> => {
    if (!result) return false
    setIsSaving(true)
    try {
      const creativeId = `saved-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const primaryVariant = (result.variants || []).find((v: any) => v.imageUrl) || {}
      const res = await fetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: 'save-creative',
          creativeId,
          tab: activeMainTab,
          prompt: promptOverride ?? currentTabState.prompt,
          generationOptions: currentTabState.generationOptions || {},
          result,
          imageUrl: primaryVariant.imageUrl || result.imageUrl || null,
        })
      })
      const data = await res.json()

      // Artificial 2-second delay to show "Saving..." with dots
      await new Promise(resolve => setTimeout(resolve, 2000))

      if (data.success) {
        setSavedIds(prev => new Set([...prev, creativeId]))
        toast.success("Creative saved to vault!")
        return true
      } else {
        throw new Error(data.error || "Save failed")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save creative")
      return false
    } finally {
      setIsSaving(false)
    }
  }

  // ── Toggle history panel ──
  const toggleHistory = () => {
    const next = !isHistoryOpen
    setIsHistoryOpen(next)
    onHistoryChange?.(next)
    if (next) fetchHistory()
  }

  const handleAdCardClick = async (ad: any) => {
    const adId = ad.adId
    setCurrentPreviewId(adId)
    updateTabState('top-ads', { mode: 'ad-details' })
    
    if (!fullData[adId]) {
      try {
        const res = await fetch(`/api/studio?action=aspects&adId=${adId}`)
        const data = await res.json()
        if (data.error) {
          toast.error(data.error)
          return
        }
        setFullData(prev => ({ ...prev, [adId]: data }))
        
        const defaults = {
          whatWorks: (data.whatWorks || []).map((_: any, i: number) => i),
          scores: Object.keys(data.scores || {}),
          psychology: Object.keys(data.psychology || {}).filter(k => data.psychology[k]?.present),
          aida: Object.keys(data.aida || {}),
          recommendations: (data.recommendations || []).map((_: any, i: number) => i),
        }
        setSelectedAspects(prev => ({ ...prev, [adId]: defaults }))
      } catch (err) {
        console.error("Failed to fetch aspects", err)
        toast.error("Failed to load ad analysis")
      }
    }
  }

  const toggleAdSelection = (adId: string) => {
    setSelectedIds(prev =>
      prev.includes(adId) ? prev.filter(id => id !== adId) : [...prev, adId]
    )
    // Clear generation inputs whenever the selection changes so stale text doesn't carry over
    updateTabState('top-ads', { prompt: '', generationOptions: {} })
    
    // Notify API about selection change if needed
    fetch("/api/studio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: 'selection-change',
        adId,
        selected: !selectedIds.includes(adId)
      })
    }).catch(err => console.warn("Failed to notify selection change", err))
  }

  const toggleAspect = (adId: string, category: string, value: any) => {
    setSelectedAspects(prev => {
      const current = prev[adId] || {}
      const cat = current[category] || []
      const nextCat = cat.includes(value) 
        ? cat.filter((v: any) => v !== value) 
        : [...cat, value]
      return { ...prev, [adId]: { ...current, [category]: nextCat } }
    })
  }

  const handleGenerate = async (optionsOverride?: any, promptOverride?: string, referenceOverride?: string, referencesOverride?: string[], docFilesOverride?: { name: string; dataUrl: string }[]) => {
    const targetTab = activeMainTab

    if (targetTab === "custom" && !currentTabState.prompt && selectedIds.length === 0 && !referenceOverride && !(docFilesOverride && docFilesOverride.length > 0)) {
      toast.error("Describe the ad, attach an image or document, or add Top Ads as context")
      return
    }
    if (targetTab === "studio" && (!currentTabState.prompt || !previewUrl)) {
      toast.error("Provide a reference and instruction")
      return
    }
    if (targetTab === "top-ads" && selectedIds.length === 0 && (!optionsOverride?.adIds || optionsOverride.adIds.length === 0)) {
      toast.error("Select at least one winning creative")
      return
    }

    updateTabState(targetTab, { isGenerating: true, mode: 'loading', progress: 0 })
    if (targetTab === 'top-ads') setTopAdsStep('results')
    
    let cur = 0
    if (generationInterval.current) clearInterval(generationInterval.current)
    generationInterval.current = setInterval(() => {
      if (pausedTabsRef.current.has(targetTab)) return
      
      // Extremely smooth and slow progress updating every 80ms
      // Designed to never 'feel' stuck but move very gradually
      let increment = 0
      if (cur < 30) {
        increment = Math.random() * 0.4 + 0.2 // Initial momentum
      } else if (cur < 60) {
        increment = Math.random() * 0.15 + 0.05
      } else if (cur < 85) {
        increment = Math.random() * 0.05 + 0.02
      } else if (cur < 95) {
        increment = Math.random() * 0.02 + 0.005
      } else {
        increment = 0.001 // Micro-crawl to keep it 'alive'
      }
      
      // Cap the simulated progress well below 100 so the animation stays visibly
      // "still working" for the whole (possibly long) generation instead of
      // parking at 99.9% and reading as finished. It only snaps to 100% when the
      // real creative arrives (see the completion handler below).
      cur = Math.min(cur + increment, 92)
      updateTabState(targetTab, { progress: cur })
    }, 80)

    try {
      let body: any = {}
      if (targetTab === "custom") {
        // Top Ads selected in the CUSTOM chat act as IMAGE REFERENCES — the ad's
        // actual creative grounds an image-to-image generation (the user's intent:
        // "use this winning creative as the style reference"). The old detour to
        // the pattern-based lane never passed the image and double-rendered text
        // (baked + overlay collision — live failure 2026-07-13). The Top Ads TAB
        // keeps its pattern-based pipeline untouched below.
        if (selectedIds.length > 0) {
          const topAdRefs = creatives
            .filter((c) => selectedIds.includes(c.adId))
            .map((c) => c.thumbnailUrl)
            .filter((u): u is string => typeof u === "string" && /^(https?:\/\/|data:image)/.test(u))
          body = {
            prompt: currentTabState.prompt,
            type: "custom",
            reference: referenceOverride || topAdRefs[0],
            references: (referencesOverride && referencesOverride.length > 0) ? referencesOverride : topAdRefs,
            useStoredAds,
            directMode,
            premium3d,
          }
        } else {
          // Generation-type wiring (additive — when only "Image" is selected this
          // is byte-identical to the previous body, so existing image gen is intact):
          //  · Story    → 9:16 ratio      · Carousel → 3 linked slides (variations)
          //  · UGC      → casual style note appended  · Premium 3D → premium3d flag
          const wantStory = genTypes.includes("Story")
          const wantCarousel = genTypes.includes("Carousel")
          const wantUGC = genTypes.includes("UGC")
          const ugcNote = wantUGC
            ? " Style: authentic user-generated content (UGC) — casual, real, phone-shot feel, native to social feeds (not a polished studio ad)."
            : ""
          body = {
            prompt: (currentTabState.prompt || "") + ugcNote,
            type: "custom",
            reference: referenceOverride,
            references: referencesOverride,
            docFiles: docFilesOverride,
            useStoredAds,
            directMode,
            premium3d,
            // Surgical follow-up edit (chat): tells the route to pass the wrapped
            // edit directive VERBATIM to image-to-image instead of the "transform
            // into a new version" remix wrapper (which rewrites the copy).
            ...(optionsOverride?.editExact ? { editExact: true } : {}),
            ...(wantStory ? { ratio: "9:16" } : {}),
            ...(wantCarousel ? { variations: 3 } : {}),
          }
        }
      } else if (targetTab === "studio") {
        body = { prompt: currentTabState.prompt, reference: referenceOverride || base64File || previewUrl, type: studioSubTab }
      } else {
        body = {
          adIds: optionsOverride?.adIds || selectedIds,
          selectedAspects,
          type: "pattern-based",
          prompt: currentTabState.prompt,
          reference: referenceOverride,
          useStoredAds,
          ...(optionsOverride || currentTabState.generationOptions || {})
        }
      }

      const response = await fetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...body,
          prompt: promptOverride || body.prompt
        })
      })

      // Gateways (Cloud Run timeout, proxies) return PLAIN TEXT, not JSON —
      // parse defensively so the user sees a readable error, not
      // "Unexpected token 'u' ... is not valid JSON" (live failure).
      const rawText = await response.text()
      let data: any
      try {
        data = JSON.parse(rawText)
      } catch {
        const gatewayMsg = /upstream request timeout/i.test(rawText)
          ? "The generation took longer than the server allows and was cut off. Please try again — a retry usually completes faster."
          : `Server returned an unexpected response (${response.status}): ${rawText.slice(0, 120)}`
        data = { error: gatewayMsg }
      }
      
      if (data.creative) {
        // Completion is terminal: once generation returns, we finish at 100% and
        // show the final output. No score-based auto-regeneration — the automation
        // must never restart itself from 0% (that caused the runaway regenerate).
        if (generationInterval.current) clearInterval(generationInterval.current)
        updateTabState(targetTab, { progress: 100 })
        
        setTimeout(() => {
          // Move current creative (if any) to history before showing the new one
          if (currentTabState.result) {
            const oldRes = currentTabState.result;
            const oldPrimaryVariant = (oldRes.variants || []).find((v: any) => v.imageUrl) || {}
            setPreviousCreatives(prev => [{
              id: `creative-${Date.now()}`,
              tab: targetTab,
              prompt: currentTabState.prompt,
              imageUrl: oldPrimaryVariant.imageUrl || oldRes.imageUrl,
              headline: oldRes.copywriting?.headline?.primary || oldRes.creativeConcept?.title || 'Creative',
              score: oldRes.creativeConcept?.targetScore || oldPrimaryVariant.score?.overall || null,
              createdAt: new Date().toISOString(),
              result: oldRes,
            }, ...prev].slice(0, 30))
          }

          setSelectedVariantIdx(0)
          setLatestResults(prev => ({ ...prev, [targetTab]: data.creative }))
          updateTabState(targetTab, {
            result: data.creative,
            mode: "complete",
            isGenerating: false
          })
          // Shared id links the chat turn to its History record (lazy image load).
          const histCreativeId = `creative-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          // Append the assistant turn to the Custom chat thread.
          if (targetTab === 'custom') {
            const assistantMsg: ChatMessage = {
              id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              role: 'assistant',
              result: data.creative,
              prompt: promptOverride || currentTabState.prompt,
              creativeId: histCreativeId,
            }
            setCustomMessages(prev => [...prev, assistantMsg])
            // Write-through to the cross-route cache: if the user navigated away
            // (Studio unmounted), the setState above is a no-op — the cache is
            // what greets them when they come back.
            studioSession.customMessages = [...(studioSession.customMessages || []), assistantMsg]
          }
          studioSession.tabStates = {
            ...(studioSession.tabStates || {}),
            [targetTab]: { ...((studioSession.tabStates || {})[targetTab] || {}), result: data.creative, mode: 'complete', isGenerating: false, progress: 100 },
          }
          window.dispatchEvent(new CustomEvent('studio:session-sync'))
          // Auto-save to history database (same id as the chat turn). Pass the
          // uploaded reference image(s) so they persist with the turn.
          autoSaveToHistory(targetTab, data.creative, histCreativeId, promptOverride || currentTabState.prompt, referencesOverride)
        }, 500)
      } else {
        if (generationInterval.current) clearInterval(generationInterval.current)
        throw new Error(data.error || "Generation failed")
      }

    } catch (err: any) {
      if (generationInterval.current) clearInterval(generationInterval.current)
      updateTabState(targetTab, { isGenerating: false, mode: targetTab === 'top-ads' ? 'ad-details' : 'standby' })
      if (targetTab === 'top-ads') setTopAdsStep('generate')
      const message = err.message || "Generation failed"
      toast.error(message)
      // Surface the failure inline in the Custom chat so it's never a silent
      // "nothing happened" — the user sees exactly why and can retry.
      if (targetTab === 'custom') {
        const errMsg: ChatMessage = { id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'assistant', error: message }
        setCustomMessages(prev => [...prev, errMsg])
        // Cross-route cache write-through (see completion handler).
        studioSession.customMessages = [...(studioSession.customMessages || []), errMsg]
      }
      studioSession.tabStates = {
        ...(studioSession.tabStates || {}),
        [targetTab]: { ...((studioSession.tabStates || {})[targetTab] || {}), isGenerating: false, mode: targetTab === 'top-ads' ? 'ad-details' : 'standby' },
      }
      window.dispatchEvent(new CustomEvent('studio:session-sync'))
    }
  }

  const cancelProcess = () => {
    if (generationInterval.current) clearInterval(generationInterval.current)
    updateTabState(activeMainTab, { isGenerating: false, mode: 'standby', progress: 0 })
    if (activeMainTab === 'top-ads') {
      setTopAdsStep('aspects')
      setSelectedIds([])
      setPreviewUrl(null)
      setCurrentPreviewId(null)
    }
  }

  // Like/dislike is per generated creative. The state key is the creative's
  // stable id (feedbackKey) so each image keeps its OWN state, and we read the
  // variant meta from THIS message's result (not the latest tab result).
  const handleFeedback = async (message: ChatMessage, feedback: 'like' | 'dislike') => {
    const key = feedbackKey(message)
    const r = message.result || {}

    // Toggle off if the same feedback is clicked again.
    const prev = feedbackState[key]
    const next: 'like' | 'dislike' | null = prev === feedback ? null : feedback

    setFeedbackState(s => ({ ...s, [key]: next }))
    // Keep the in-memory chat message in sync so the state also survives a
    // re-render from the same session without a round-trip.
    setCustomMessages(msgs => msgs.map(m => (m.id === message.id ? { ...m, feedback: next } : m)))

    if (next) {
      setIsLearning(true)
      setTimeout(() => setIsLearning(false), 3000)
    }

    // Persist the like/dislike onto the History record so it restores when the
    // chat is reopened later (keyed by creativeId).
    if (message.creativeId) {
      fetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: 'save-feedback', creativeId: message.creativeId, feedback: next }),
      }).catch(() => { /* non-blocking */ })
    }

    // Toggling off doesn't feed the preference learner — nothing more to do.
    if (!next) return

    // Match the exact variant when the key IS a variant id (legacy variant grid);
    // for a chat creative the key is the creativeId, so fall back to the primary.
    const variant =
      (r.variants || []).find((v: any) => v.id === key) ||
      (r.variants || []).find((v: any) => v.imageUrl) ||
      (r.variants || [])[0] ||
      {}
    try {
      await fetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: 'feedback',
          generationId: r.generationId || '',
          variantId: variant.id || key,
          feedback: next,
          variantMeta: {
            label: variant?.label || variant.id || key,
            psychologyFramework: variant?.id || '',
            colorPalette: r.visualDesign?.colorPalette || undefined,
            layoutType: r.visualDesign?.layout || undefined,
            headline: r.copywriting?.headline?.primary || undefined,
            tone: r.tone || undefined,
            score: variant?.score?.overall || undefined,
          }
        })
      })
      toast.success(next === 'like' ? 'Preference saved — will generate more like this' : 'Noted — will avoid this style')
    } catch {
      toast.error("Failed to save feedback")
    }
  }

  return (
    <div className={cn("flex flex-col bg-background text-foreground font-sans", isHistoryOpen ? "min-h-full" : "h-full overflow-hidden")} suppressHydrationWarning>

      {/* Studio header — chat-conversation chrome. AppShell topbar already
          provides the app-level header; this is the Studio-local topbar + tabs.
          Hidden entirely in History view (History has its own header + Back). */}
      {!isHistoryOpen && (() => {
        const subtitle =
          activeMainTab === "custom" ? "Custom · chat conversation"
          : activeMainTab === "top-ads" ? "Top ads · winning library"
          : activeMainTab === "studio" ? "Reference studio · transform assets"
          : "Ad library · brand & competitor intelligence"
        const studioTabs: { id: string; label: string; icon?: typeof Database }[] = [
          { id: "custom", label: "Custom" },
          { id: "top-ads", label: "Top ads" },
          // Ad library tab hidden per 2026-07-13 request — uncomment to restore
          // (its panel code stays intact below, just unreachable):
          // { id: "ad-library", label: "Ad library", icon: Database },
        ]
        return (
          <header className="z-20 shrink-0 border-b border-border bg-background/80 backdrop-blur-xl">
            {/* Top row — identity + chat-level actions */}
            <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-primary text-white shadow-sm">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold tracking-tight">Studio</h1>
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                {activeMainTab !== "ad-library" && (
                  <button
                    onClick={handleNewChat}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition-all hover:brightness-105 active:translate-y-px"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">New chat</span>
                  </button>
                )}
                <button
                  onClick={toggleHistory}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary transition-all hover:bg-primary/15"
                >
                  <History className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">History</span>
                </button>
                {onClose && (
                  <button
                    onClick={onClose}
                    aria-label="Close"
                    className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            {/* Tabs row — source switcher */}
            <nav
              role="tablist"
              aria-label="Creative sources"
              className="flex items-center gap-1 overflow-x-auto px-2 sm:px-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {studioTabs.map((t) => {
                const Icon = t.icon
                const selected = activeMainTab === t.id
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={selected}
                    onClick={() =>
                      t.id === "top-ads" ? setTopAdsModalOpen(true) : setActiveMainTab(t.id)
                    }
                    className={cn(
                      "relative flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[13px] font-medium transition-colors",
                      selected ? "text-primary" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {Icon && <Icon className="h-3.5 w-3.5" />}
                    {t.label}
                    {selected && (
                      <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" />
                    )}
                  </button>
                )
              })}
            </nav>
          </header>
        )
      })()}

      {/* Main Container */}
        {/* History view — rendered in normal page flow (NOT an overlay) so it
            scrolls together with the main page; no internal scroll. */}
        {isHistoryOpen ? (
          <div className="w-full px-4 md:px-6 py-5">
            <CreativeHistoryView
              onClose={() => { setIsHistoryOpen(false); onHistoryChange?.(false); }}
              onRegenerate={({ conversationId: convId, messages }) => {
                applyRestoredConversation(convId, messages || []);
              }}
            />
          </div>
        ) : (
        <>
        <main className="flex-1 flex flex-col md:flex-row overflow-hidden w-full relative min-h-0">

        {/* Brief sidebar — Custom uses the bottom composer instead; Top Ads
            only shows it when there's an in-memory generation archive. */}
        <aside className={cn(
          "w-full md:w-[250px] border-b md:border-b-0 md:border-r border-border flex flex-col bg-card/50 transition-all duration-300 z-40 shrink-0",
          activeMainTab === 'custom' && "hidden",
          activeMainTab === 'top-ads' && previousCreatives.length === 0 && "hidden"
        )}>
          <div className="p-4 shrink-0 border-b border-white/[0.04]">
            <div className="flex items-center justify-between">
              <h2 className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1.5 uppercase tracking-wider">
                {currentTabState.mode === 'complete' ? (
                  <>
                    <History className="w-3 h-3 text-sky-400" />
                    Visual History
                  </>
                ) : (
                  <>
                    <LayoutGrid className="w-3 h-3" />
                    {activeMainTab === "studio" ? "Source assets" : "Brief"}
                  </>
                )}
              </h2>
              {currentTabState.mode === 'complete' && latestResults[activeMainTab] && currentTabState.result !== latestResults[activeMainTab] && (
                <button 
                  onClick={() => {
                    updateTabState(activeMainTab, { result: latestResults[activeMainTab] });
                    setSelectedVariantIdx(0);
                  }}
                  className="px-2 py-1 bg-sky-600/10 text-sky-400 hover:bg-sky-600 hover:text-white border border-sky-500/20 rounded-md text-[9px] font-bold uppercase tracking-wider transition-all animate-in fade-in slide-in-from-right-1 duration-300"
                >
                  View Latest
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 md:py-4 space-y-3 custom-scrollbar min-h-0 max-h-[40vh] md:max-h-none">
            {activeMainTab === "studio" && (
              <div className="space-y-4 animate-in slide-in-from-bottom-2">
                <div className="grid grid-cols-2 bg-muted p-0.5 rounded-lg border border-border">
                  <button onClick={() => setStudioSubTab("image")} className={cn("h-8 rounded-md flex items-center justify-center gap-1.5 text-[11px] font-medium transition-all", studioSubTab === "image" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                    <ImageIcon className="w-3.5 h-3.5" /> Image
                  </button>
                  <button onClick={() => setStudioSubTab("video")} className={cn("h-8 rounded-md flex items-center justify-center gap-1.5 text-[11px] font-medium transition-all", studioSubTab === "video" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                    <Film className="w-3.5 h-3.5" /> Video
                  </button>
                </div>

                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    "w-full h-28 bg-muted/30 border border-dashed rounded-xl flex flex-col items-center justify-center cursor-pointer transition-all hover:bg-muted/50 relative overflow-hidden group",
                    previewUrl ? "border-primary/30" : "border-border"
                  )}
                >
                  {previewUrl ? (
                    studioSubTab === "image" ? (
                      <img src={previewUrl} className="w-full h-full object-cover" alt="Ref" />
                    ) : (
                      <video src={previewUrl} className="w-full h-full object-cover" autoPlay muted loop />
                    )
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                       <UploadCloud className="w-7 h-7 opacity-40" />
                       <p className="text-[11px] font-medium opacity-60">Upload reference {studioSubTab}</p>
                    </div>
                  )}
                  {previewUrl && (
                    <button onClick={(e) => { e.stopPropagation(); setPreviewUrl(null); }} className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 flex items-center justify-center border border-white/20 hover:bg-destructive/20 transition-all text-white">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input type="file" ref={fileInputRef} className="hidden" accept={studioSubTab === "image" ? "image/*" : "video/*"} onChange={(e) => {
                   const file = e.target.files?.[0]
                   if (file) {
                     setPreviewUrl(URL.createObjectURL(file))
                     const reader = new FileReader()
                     reader.onloadend = () => setBase64File(reader.result as string)
                     reader.readAsDataURL(file)
                   }
                }} />

                <div className="space-y-2 pt-3 border-t border-white/[0.04]">
                   <h3 className="text-[11px] font-medium text-muted-foreground">Transform Instructions</h3>
                    <textarea 
                      value={currentTabState.prompt}
                      onChange={(e) => updateTabState('studio', { prompt: e.target.value })}
                      placeholder={`Describe how the AI should adapt this ${studioSubTab}...`}
                      className="w-full h-20 bg-muted/20 border border-border rounded-lg p-3 text-sm outline-none focus:ring-1 focus:ring-primary/30 transition-all placeholder:opacity-30 resize-none text-foreground [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
                    />
                </div>
              </div>
            )}

            {activeMainTab === "custom" && (
              <div className="flex-1 space-y-3 animate-in slide-in-from-bottom-2 flex flex-col h-full min-h-0">
                <div className="flex items-center justify-between shrink-0">
                  <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Prompt</h3>
                  <div className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                </div>
                <textarea
                  value={currentTabState.prompt}
                  onChange={(e) => updateTabState('custom', { prompt: e.target.value })}
                  placeholder="What should this creative communicate? Audience, offer, tone…"
                  className="w-full flex-1 min-h-[120px] bg-muted/20 border border-border rounded-xl p-4 text-sm outline-none focus:ring-1 focus:ring-primary/30 transition-all leading-relaxed placeholder:opacity-30 custom-scrollbar resize-none text-foreground/80"
                />
                {/* Direct mode: bypass pipeline, send prompt straight to image model */}
                <div className="shrink-0 rounded-md border border-primary/40 bg-primary/5 p-2.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={directMode}
                      onChange={(e) => setDirectMode(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] font-medium text-foreground leading-tight">
                        Direct mode (recommended)
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5 leading-snug">
                        {directMode
                          ? "ON — your prompt goes straight to the image model. No brief generation, no text overlay. One generation, full control."
                          : "OFF — full pipeline: Claude brief → 3 variants → text overlay. More processing, more chances for noise."}
                      </div>
                    </div>
                  </label>
                </div>
                {/* A/B toggle: stored ad library as reference (only relevant when NOT in direct mode) */}
                {!directMode && (
                  <div className="shrink-0 rounded-md border border-border bg-card/60 p-2.5">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useStoredAds}
                        onChange={(e) => setUseStoredAds(e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] font-medium text-foreground leading-tight">
                          Use stored ads as reference
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-0.5 leading-snug">
                          {useStoredAds
                            ? "ON — AI consults your uploaded ad library for style + patterns."
                            : "OFF — AI generates freely without library constraints."}
                        </div>
                      </div>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* Generated Output History List in Sidebar */}
              <div className={cn(
                "mt-4 pt-4 border-t border-white/[0.04]",
                currentTabState.mode === 'complete' && "mt-0 pt-0 border-t-0"
              )}>
                {previousCreatives.length > 0 && currentTabState.mode !== 'complete' && (
                  <h3 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <History className="w-3 h-3" /> Generation Archive
                  </h3>
                )}
                <div className="flex flex-col gap-2">
                  {previousCreatives
                    .filter(item => activeMainTab === 'top-ads' || item.tab === activeMainTab)
                    .map((item, idx) => (
                    <div 
                      key={item.id || idx} 
                      className={cn(
                        "group p-2.5 rounded-xl border transition-all cursor-pointer mb-2",
                        currentTabState.result === item.result 
                          ? "bg-primary/10 border-primary/30 shadow-sm" 
                          : "bg-muted/30 border-border hover:bg-muted/50 hover:border-primary/20"
                      )}
                      onClick={() => {
                        updateTabState(activeMainTab, { prompt: item.prompt });
                        if (item.result) {
                          updateTabState(activeMainTab, { result: item.result, mode: 'complete', progress: 100 });
                          setSelectedVariantIdx(0);
                        }
                      }}
                    >
                       <div className="flex items-center gap-3 min-w-0">
                         {item.imageUrl && (
                           <div className="w-10 h-10 rounded-lg shrink-0 bg-muted overflow-hidden border border-border shadow-sm">
                             <img src={item.imageUrl} className="w-full h-full object-cover" alt="" />
                           </div>
                         )}
                         <div className="min-w-0">
                           <p className="text-[11px] font-bold text-foreground truncate max-w-[140px] leading-tight">{item.headline}</p>
                           <p className="text-[9px] text-muted-foreground truncate max-w-[140px] mt-0.5">{item.prompt}</p>
                         </div>
                       </div>
                       <button
                         onClick={(e) => {
                           e.stopPropagation();
                           setRegenerateConfirm({ prompt: item.prompt, result: item.result, tab: activeMainTab });
                         }}
                         className="opacity-0 group-hover:opacity-100 p-2 bg-sky-500/10 text-sky-400 hover:bg-sky-500 hover:text-white rounded-lg transition-all shrink-0 ml-2 shadow-inner"
                         title="Regenerate"
                       >
                         <Zap className="w-3.5 h-3.5" />
                       </button>
                    </div>
                  ))}
                </div>
              </div>
            
            {/* ── Ad Library Tab ── */}
            {activeMainTab === "ad-library" && (
              <div className="flex-1 space-y-3 animate-in slide-in-from-bottom-2 flex flex-col h-full min-h-0 overflow-y-auto custom-scrollbar">
                {/* ── Library Sync Panel ─────────────────────────────── */}
                <div className="shrink-0 rounded-xl border border-border bg-card p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Database className="h-3.5 w-3.5 text-primary" />
                      <span className="text-xs font-semibold">Meta Ad Library</span>
                    </div>
                    {libraryStats?.lastSyncAt && (
                      <span className="text-[10px] text-muted-foreground">
                        Synced {new Date(libraryStats.lastSyncAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                  {libraryStats && libraryStats.totalAds > 0 ? (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                          <Database className="w-3.5 h-3.5 text-sky-500" /> Stored
                        </div>
                        <div className="text-base font-semibold tabular-nums mt-0.5">{libraryStats.totalAds}</div>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                          <Activity className="w-3.5 h-3.5 text-emerald-500" /> Active
                        </div>
                        <div className="text-base font-semibold tabular-nums text-emerald-500 mt-0.5">{libraryStats.activeAds}</div>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                          <Brain className="w-3.5 h-3.5 text-primary" /> Patterns
                        </div>
                        <div className="text-base font-semibold tabular-nums text-primary mt-0.5">{libraryStats.patternsExtracted}</div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      No ads synced yet. Run a sync to pull HolaPrime + 12 competitors from Meta.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      disabled={syncRunning}
                      onClick={async () => {
                        setSyncRunning(true)
                        setSyncSummary(null)
                        try {
                          const res = await fetch('/api/adlibrary?action=sync-all')
                          const data = await res.json()
                          if (data.error) {
                            toast.error('Meta sync failed: ' + data.error)
                          } else {
                            const r = data.result
                            setSyncSummary({
                              totalNewAds: r.totalNewAds,
                              totalUpdatedAds: r.totalUpdatedAds,
                              patternsExtracted: r.patternsExtracted,
                              durationMs: r.durationMs,
                            })
                            toast.success(`Meta sync · ${r.totalNewAds} new · ${r.patternsExtracted} patterns`)
                          }
                        } catch (err: any) {
                          toast.error('Meta sync error: ' + err.message)
                        } finally {
                          setSyncRunning(false)
                        }
                      }}
                      className="h-8 text-[11px] font-semibold rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                      title="Pull ads from Meta Ad Library API (requires API access approval)"
                    >
                      {syncRunning ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCcw className="h-3 w-3" />
                      )}
                      From Meta
                    </button>
                    <button
                      disabled={syncRunning}
                      onClick={async () => {
                        setSyncRunning(true)
                        setSyncSummary(null)
                        try {
                          const res = await fetch('/api/adlibrary?action=sync-local')
                          const data = await res.json()
                          if (data.error) {
                            toast.error('Local sync failed: ' + data.error)
                          } else {
                            const r = data.result
                            setSyncSummary({
                              totalNewAds: r.totalNewAds,
                              totalUpdatedAds: r.totalUpdatedAds,
                              patternsExtracted: r.patternsExtracted,
                              durationMs: r.durationMs,
                            })
                            if (r.filesFound === 0) {
                              toast.info('No image files found — drop ads into public/ad-library-uploads/<brand>/')
                            } else {
                              toast.success(`Local sync · ${r.filesFound} files · ${r.totalNewAds} new · ${r.patternsExtracted} patterns`)
                            }
                          }
                        } catch (err: any) {
                          toast.error('Local sync error: ' + err.message)
                        } finally {
                          setSyncRunning(false)
                        }
                      }}
                      className="h-8 text-[11px] font-semibold rounded-md border border-border bg-card hover:bg-accent transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
                      title="Read images from public/ad-library-uploads/<brand>/ — no Meta API needed"
                    >
                      {syncRunning ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCcw className="h-3 w-3" />
                      )}
                      From Uploads
                    </button>
                  </div>
                  {syncSummary && (
                    <div className="text-[10px] text-muted-foreground border-t border-border pt-2">
                      Last run: +{syncSummary.totalNewAds} new · {syncSummary.totalUpdatedAds} updated · {syncSummary.patternsExtracted} patterns in {(syncSummary.durationMs / 1000).toFixed(1)}s
                    </div>
                  )}
                  {libraryStats?.brandBreakdown && libraryStats.brandBreakdown.length > 0 && (
                    <details className="text-[10px] text-muted-foreground">
                      <summary className="cursor-pointer hover:text-foreground">
                        Brand breakdown ({libraryStats.brandBreakdown.length} brands)
                      </summary>
                      <div className="mt-2 space-y-0.5 max-h-32 overflow-y-auto pr-1">
                        {libraryStats.brandBreakdown.map((b) => (
                          <div key={b.brand} className="flex items-center justify-between">
                            <span className="truncate">{b.brand}</span>
                            <span className="tabular-nums text-foreground">
                              {b.active}/{b.total}
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>

                {/* Source Toggle */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setAdLibrarySource('own')}
                    className={cn("flex-1 px-2 py-1.5 text-[10px] font-semibold rounded-md transition-all border", adLibrarySource === 'own' ? "bg-sky-600/20 text-sky-400 border-sky-500/30" : "bg-muted/10 text-muted-foreground border-white/[0.06]")}
                  >Our Ads</button>
                  <button
                    onClick={() => setAdLibrarySource('competitor')}
                    className={cn("flex-1 px-2 py-1.5 text-[10px] font-semibold rounded-md transition-all border", adLibrarySource === 'competitor' ? "bg-orange-600/20 text-orange-400 border-orange-500/30" : "bg-muted/10 text-muted-foreground border-white/[0.06]")}
                  >Competitors</button>
                </div>

                {/* Search / Fetch Controls */}
                {adLibrarySource === 'competitor' && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={adLibrarySearch}
                      onChange={(e) => setAdLibrarySearch(e.target.value)}
                      placeholder="Search competitor (e.g. FTMO, Funded Next)..."
                      className="w-full bg-muted/20 border border-border rounded-lg px-3 py-2 text-xs outline-none focus:ring-1 focus:ring-primary/30 text-foreground"
                    />
                    {/* Quick competitor chips */}
                    <div className="flex flex-wrap gap-1">
                      {['FTMO', 'Funded Next', 'The Funded Trader', 'Topstep', 'E8 Funding'].map(name => (
                        <button
                          key={name}
                          onClick={() => { setAdLibrarySearch(name); }}
                          className="px-2 py-0.5 bg-muted/20 text-[9px] rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-all border border-white/[0.04]"
                        >{name}</button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Fetch Button */}
                <button
                  disabled={adLibraryLoading || (adLibrarySource === 'competitor' && !adLibrarySearch)}
                  onClick={async () => {
                    setAdLibraryLoading(true);
                    setAdLibraryAds([]);
                    try {
                      const endpoint = adLibrarySource === 'own'
                        ? '/api/adlibrary?action=own&limit=25'
                        : `/api/adlibrary?action=competitor&q=${encodeURIComponent(adLibrarySearch)}&limit=15`;
                      const res = await fetch(endpoint);
                      const data = await res.json();
                      if (data.error) {
                        toast.error(data.error);
                      } else {
                        setAdLibraryAds(data.ads || []);
                        toast.success(`Found ${data.totalCount || 0} ads from ${adLibrarySource === 'own' ? 'Hola Prime' : adLibrarySearch}`);
                      }
                    } catch (err: any) {
                      toast.error('Failed to fetch ads: ' + err.message);
                    } finally {
                      setAdLibraryLoading(false);
                    }
                  }}
                  className="w-full h-9 bg-sky-600/80 hover:bg-sky-600 text-white rounded-lg font-semibold text-[11px] flex items-center justify-center gap-2 transition-all disabled:opacity-40 shrink-0"
                >
                  {adLibraryLoading ? (
                    <>
                      <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Fetching from Meta...
                    </>
                  ) : (
                    <>
                      <Database className="w-3.5 h-3.5" />
                      {adLibrarySource === 'own' ? 'Fetch Hola Prime Ads' : `Search "${adLibrarySearch || '...'}"`}
                    </>
                  )}
                </button>

                {/* Brand DNA Extract Button */}
                {adLibrarySource === 'own' && (
                  <button
                    disabled={brandDNALoading}
                    onClick={async () => {
                      setBrandDNALoading(true);
                      try {
                        const res = await fetch('/api/adlibrary?action=brand-dna');
                        const data = await res.json();
                        if (data.error) {
                          toast.error(data.error);
                        } else {
                          setBrandDNA(data.brandDNA);
                          toast.success(`Brand DNA extracted from ${data.adsSummary?.totalAds || 0} ads!`);
                        }
                      } catch (err: any) {
                        toast.error('Failed to extract Brand DNA: ' + err.message);
                      } finally {
                        setBrandDNALoading(false);
                      }
                    }}
                    className="w-full h-9 bg-gradient-to-r from-purple-600/80 to-pink-600/80 hover:from-purple-600 hover:to-pink-600 text-white rounded-lg font-semibold text-[11px] flex items-center justify-center gap-2 transition-all disabled:opacity-40 shrink-0"
                  >
                    {brandDNALoading ? (
                      <>
                        <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        Extracting Brand DNA...
                      </>
                    ) : (
                      <>
                        <Brain className="w-3.5 h-3.5" />
                        {brandDNA ? '✓ Brand DNA Loaded — Refresh' : 'Extract Brand DNA'}
                      </>
                    )}
                  </button>
                )}

                {/* Brand DNA Summary */}
                {brandDNA && adLibrarySource === 'own' && (
                  <div className="bg-gradient-to-b from-purple-500/10 to-transparent border border-purple-500/20 rounded-lg p-3 space-y-2">
                    <h4 className="text-[10px] font-bold text-purple-400 uppercase tracking-wider">🧬 Brand DNA Active</h4>
                    <div className="space-y-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        <span className="text-muted-foreground">Colors:</span>{' '}
                        <span className="text-foreground/70">{brandDNA.colorPalette?.primary}, {brandDNA.colorPalette?.secondary}, {brandDNA.colorPalette?.accent}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        <span className="text-muted-foreground">Style:</span>{' '}
                        <span className="text-foreground/70">{brandDNA.visualStyle?.overallAesthetic}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        <span className="text-muted-foreground">Tone:</span>{' '}
                        <span className="text-foreground/70">{brandDNA.copyPatterns?.toneOfVoice}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        <span className="text-muted-foreground">Maturity:</span>{' '}
                        <span className="text-foreground/70">{brandDNA.consistency?.brandMaturityLevel}</span>
                      </div>
                    </div>
                    <p className="text-[9px] text-green-400/70 mt-1">✓ This DNA is auto-injected into all creative generations</p>
                  </div>
                )}

                {/* Ad List */}
                {adLibraryAds.length > 0 && (
                  <div className="space-y-2 flex-1">
                    <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{adLibraryAds.length} Ads Found</h4>
                    <div className="space-y-1.5">
                      {adLibraryAds.slice(0, 20).map((ad: any, idx: number) => (
                        <div key={ad.id || idx} className="bg-muted/10 border border-white/[0.04] rounded-lg p-2.5 space-y-1.5 hover:border-white/[0.08] transition-all">
                          <div className="flex items-center justify-between">
                            <span className={cn("text-[9px] font-bold px-1.5 py-0.5 rounded-full", ad.isActive ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400")}>
                              {ad.isActive ? '🟢 ACTIVE' : '🔴 STOPPED'}
                            </span>
                            <span className="text-[9px] text-muted-foreground">{ad.daysRunning || 0}d running</span>
                          </div>
                          {ad.ad_creative_link_titles?.[0] && (
                            <p className="text-[11px] text-foreground/80 font-medium leading-tight">{ad.ad_creative_link_titles[0]}</p>
                          )}
                          {ad.ad_creative_bodies?.[0] && (
                            <p className="text-[10px] text-muted-foreground leading-snug line-clamp-2">{ad.ad_creative_bodies[0]}</p>
                          )}
                          <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                            {ad.publisher_platforms && <span>{ad.publisher_platforms.join(', ')}</span>}
                            {ad.spend && <span>Spend: ${ad.spend.lower_bound}-${ad.spend.upper_bound}</span>}
                          </div>
                          {ad.ad_snapshot_url && (
                            <a href={ad.ad_snapshot_url} target="_blank" rel="noopener noreferrer" className="text-[9px] text-sky-400 hover:underline">View Snapshot →</a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Empty state */}
                {!adLibraryLoading && adLibraryAds.length === 0 && (
                  <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-6">
                    <Database className="w-8 h-8 text-muted-foreground" />
                    <p className="text-[11px] text-muted-foreground max-w-[200px]">
                      Fetch ads from Meta Ad Library to analyze brand patterns and competitor intelligence
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Restored sidebar Generate CTA for Custom and Studio tabs */}
          {(activeMainTab === 'custom' || activeMainTab === 'studio') && (
            <div className="p-4 border-t border-border shrink-0">
              <Button
                size="lg"
                disabled={currentTabState.isGenerating}
                onClick={() => {
                  if (currentTabState.mode === 'complete') {
                    setRegenerateConfirm({
                      prompt: currentTabState.prompt,
                      tab: activeMainTab,
                      result: currentTabState.result
                    })
                  } else {
                    handleGenerate()
                  }
                }}
                className="w-full font-semibold tracking-wide gap-2 cursor-pointer disabled:cursor-not-allowed group"
              >
                {currentTabState.isGenerating ? "Processing..." : "Generate"}
                <Sparkles className="w-4 h-4 group-hover:scale-110 transition-transform" />
              </Button>
            </div>
          )}
        </aside>

        {/* Viewport */}
        <section 
          ref={scrollRef}
          className="flex-1 bg-background relative flex flex-col min-w-0 min-h-0 overflow-y-auto custom-scrollbar scroll-smooth"
        >
          
          <div className="absolute inset-0 opacity-[0.03] dark:opacity-[0.015] pointer-events-none"
            style={{ backgroundImage: 'radial-gradient(circle, currentColor 1px, transparent 1px)', backgroundSize: '60px 60px' }}
          />

          {/* Custom tab → chat conversation thread. Other tabs keep the
              standby / ad-details / loading / complete viewport below. */}
          {activeMainTab === "custom" ? (
            <StudioChatThread
              messages={customMessages}
              isGenerating={currentTabState.isGenerating}
              progress={currentTabState.progress}
              isPaused={pausedTabsRef.current.has(activeMainTab)}
              onTogglePause={() => {
                if (pausedTabsRef.current.has(activeMainTab)) {
                  pausedTabsRef.current.delete(activeMainTab)
                } else {
                  pausedTabsRef.current.add(activeMainTab)
                }
                forceUpdate({})
              }}
              onCancel={cancelProcess}
              emptyState={
                <StudioEmptyStage
                  showStarters={false}
                  description="Describe the ad you want or add a reference. Variations appear right here in the conversation."
                  onPickStarter={(p) => updateTabState("custom", { prompt: p })}
                />
              }
              savedMsgIds={savedMsgIds}
              isSaving={isSaving}
              onSave={handleSaveMessage}
              onExport={exportImage}
              onExpand={(url, title) => setPreviewImagePopup({ url, title })}
              onExpandCreative={openCreativePopup}
              feedbackState={feedbackState}
              onFeedback={handleFeedback}
            />
          ) : (
          <>

          {/* STANDBY MODE */}
          {currentTabState.mode === "standby" && (
            <div className="flex-1 flex flex-col min-h-full">
              {activeMainTab === "top-ads" && (
                <div className="flex-1 flex flex-col">
                  <div className="px-4 md:px-8 py-5 md:py-8 border-b border-white/[0.04] relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-sky-500/5 via-transparent to-transparent pointer-events-none" />
                    
                    <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-sky-400 uppercase tracking-widest">
                          <Database className="size-3" /> Pattern Repository
                        </div>
                        <h2 className="text-2xl md:text-3xl font-black italic text-foreground uppercase tracking-tighter leading-none">
                          Winning <span className="text-sky-500">Library</span>
                        </h2>
                        <p className="text-[11px] text-muted-foreground font-medium max-w-sm hidden sm:block">
                          Select winning patterns to generate high-converting variations.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 lg:gap-4">
                        {/* selection & analyze - HIDDEN ON MOBILE HEADER, SHOWN ON DESKTOP */}
                        <div className={cn(
                          "hidden lg:flex items-center gap-3 bg-muted/50 backdrop-blur-xl px-3 py-2 rounded-md border border-border transition-all duration-500 shadow-sm overflow-hidden",
                          selectedIds.length > 0 ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0 pointer-events-none"
                        )}>
                          <div className="flex flex-col items-start px-1">
                            <span className="text-[9px] font-black text-sky-400 uppercase tracking-widest">{selectedIds.length} SELECTED</span>
                            <div className="flex gap-0.5 mt-0.5">
                              {Array.from({ length: Math.min(selectedIds.length, 3) }).map((_, i) => (
                                <div key={i} className="size-1 rounded-full bg-sky-500 shadow-[0_0_8px_rgba(0,122,255,0.6)] animate-pulse" />
                              ))}
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              const ad = creatives.find(c => c.adId === selectedIds[0])
                              if (ad) handleAdCardClick(ad)
                            }}
                            className="btn-gradient text-white h-9 px-5 rounded-xl font-black text-[10px] uppercase tracking-wider flex items-center gap-2 transition-all active:scale-95 shadow-[0_10px_20px_-5px_rgba(0,102,223,0.4)] group"
                          >
                            Analyze <ArrowRight className="size-3.5 group-hover:translate-x-0.5 transition-transform" />
                          </button>
                        </div>

                        {/* Pagination - HIDDEN ON MOBILE HEADER */}
                        {totalPages > 1 && (
                          <div className="hidden lg:flex items-center bg-muted/50 backdrop-blur-xl p-1.5 rounded-md border border-border shadow-sm h-12">
                            <button
                              disabled={currentPage === 1}
                              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                              className={cn(
                                "size-9 rounded-xl flex items-center justify-center transition-all",
                                currentPage === 1 
                                  ? "text-muted-foreground cursor-not-allowed opacity-30" 
                                  : "text-muted-foreground hover:text-foreground hover:bg-muted active:scale-90"
                              )}
                            >
                              <ChevronLeftIcon className="size-4" />
                            </button>
                            
                            <div className="px-4 flex items-center justify-center min-w-[60px]">
                              <span className="text-[11px] font-black text-foreground px-3 py-1.5 bg-primary/10 rounded-lg border border-primary/20 shadow-sm">
                                {currentPage < 10 ? `0${currentPage}` : currentPage}
                              </span>
                            </div>

                            <button
                              disabled={currentPage === totalPages}
                              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                              className={cn(
                                "size-9 rounded-xl flex items-center justify-center transition-all",
                                currentPage === totalPages 
                                  ? "text-muted-foreground cursor-not-allowed opacity-30" 
                                  : "text-muted-foreground hover:text-foreground hover:bg-muted active:scale-90"
                              )}
                            >
                              <ChevronRightIcon className="size-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Ad Grid - Fixed columns */}
                  <div className="flex-1 p-3 md:p-6">
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4 max-w-[1600px] mx-auto pb-16">
                      {displayedCreatives.map((ad, idx) => (
                        <div 
                          key={`lib-${ad.adId || idx}`}
                          onClick={() => toggleAdSelection(ad.adId)}
                          className={cn(
                            "group relative rounded-xl overflow-hidden border transition-all duration-300 cursor-pointer",
                            selectedIds.includes(ad.adId) 
                              ? "border-sky-500 shadow-[0_0_20px_rgba(0,102,223,0.15)]" 
                              : "border-white/[0.06] hover:border-white/15 hover:-translate-y-1"
                          )}
                        >
                          <div className="aspect-[4/5] relative overflow-hidden">
                            <img src={ad.thumbnailUrl} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-500" alt="" />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                            
                            {/* Score Badge */}
                            <div className="absolute top-2 left-2">
                               <div className="bg-black/40 backdrop-blur-md px-2 py-0.5 rounded-md border border-border flex items-center gap-1">
                                 <div className="w-1 h-1 rounded-full bg-primary animate-pulse" />
                                 <span className="text-[10px] font-bold text-white font-mono">{ad.compositeRating || '—'}</span>
                               </div>
                            </div>

                            {/* Selection Indicator */}
                            {selectedIds.includes(ad.adId) && (
                              <div className="absolute inset-0 border-2 border-sky-500/50 rounded-xl pointer-events-none" />
                            )}
                             {/* Eye Button (Preview) */}
                             <button 
                               onClick={(e) => { e.stopPropagation(); setPreviewImagePopup({ url: ad.thumbnailUrl, title: ad.adName }); }}
                               className="absolute top-2 right-2 w-7 h-7 rounded-md bg-white/20 border border-white/20 flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all hover:bg-white group-hover:bg-white hover:text-black shadow-lg"
                             >
                               <Eye className="w-3.5 h-3.5 text-white group-hover:text-primary transition-colors" />
                            </button>

                            <div className="absolute bottom-2 left-2 right-2 space-y-0.5 pointer-events-none">
                               <h3 className="text-[11px] font-semibold text-white truncate">{ad.adName || "Unnamed"}</h3>
                               <div className="flex items-center gap-1">
                                 <div className="w-1 h-1 rounded-full bg-emerald-500" />
                                 <span className="text-[9px] font-bold text-emerald-400">{ad.ctr ? (ad.ctr * 100).toFixed(2) : "—"}% CTR</span>
                               </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Mobile Only Pagination - Bottom of list as requested */}
                    {totalPages > 1 && (
                      <div className="lg:hidden flex justify-center py-6 pb-24">
                        <div className="flex items-center bg-white/[0.03] backdrop-blur-xl p-2 rounded-md border border-white/[0.08] shadow-sm h-14">
                          <button
                            disabled={currentPage === 1}
                            onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                            className={cn(
                              "size-10 rounded-xl flex items-center justify-center transition-all",
                              currentPage === 1 
                                ? "text-zinc-800 cursor-not-allowed opacity-50" 
                                : "text-muted-foreground hover:text-white"
                            )}
                          >
                            <ChevronLeftIcon className="size-5" />
                          </button>
                          
                          <div className="px-5 flex items-center justify-center min-w-[70px]">
                            <span className="text-[14px] font-black text-white px-4 py-2 bg-sky-600/10 rounded-lg border border-sky-500/20 shadow-[0_0_20px_rgba(0,102,223,0.1)]">
                              {currentPage < 10 ? `0${currentPage}` : currentPage}
                            </span>
                          </div>

                          <button
                            disabled={currentPage === totalPages}
                            onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                            className={cn(
                              "size-10 rounded-xl flex items-center justify-center transition-all",
                              currentPage === totalPages 
                                ? "text-zinc-800 cursor-not-allowed opacity-50" 
                                : "text-muted-foreground hover:text-white"
                            )}
                          >
                            <ChevronRightIcon className="size-5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Mobile Mobile Sticky Bar for Selection & Analyze */}
                  <div className={cn(
                    "lg:hidden fixed bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-48px)] max-w-sm z-[100] transition-all duration-500",
                    selectedIds.length > 0 ? "translate-y-0 opacity-100" : "translate-y-24 opacity-0 pointer-events-none"
                  )}>
                    <div className="bg-background/90 backdrop-blur-2xl px-4 py-3 rounded-md border border-white/[0.1] shadow-sm flex items-center justify-between gap-4">
                      <div className="flex flex-col items-start min-w-[100px]">
                        <span className="text-[10px] font-black text-sky-400 uppercase tracking-widest leading-none">{selectedIds.length} SELECTED</span>
                        <div className="flex gap-1 mt-1.5">
                          {Array.from({ length: Math.min(selectedIds.length, 3) }).map((_, i) => (
                            <div key={i} className="size-1.5 rounded-full bg-sky-500 shadow-[0_0_8px_rgba(0,122,255,0.6)] animate-pulse" />
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          const ad = creatives.find(c => c.adId === selectedIds[0])
                          if (ad) handleAdCardClick(ad)
                        }}
                        className="btn-gradient flex-1 text-white h-11 rounded-xl font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95 shadow-sm"
                      >
                        Analyze Now <ArrowRight className="size-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeMainTab === "custom" && (
                <StudioEmptyStage
                  showStarters={false}
                  description="Describe the ad you want or add a reference. Variations appear right here in the conversation."
                  onPickStarter={(p) => updateTabState("custom", { prompt: p })}
                />
              )}

              {(activeMainTab === "studio" || activeMainTab === "ad-library") && (
                <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4 min-h-[400px]">
                  <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-border bg-muted text-primary">
                    {activeMainTab === "studio" ? <ImageIcon className="h-6 w-6" /> : <Database className="h-6 w-6" />}
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-semibold tracking-tight">
                      {activeMainTab === "studio" ? "Transform a reference" : "Build your ad library"}
                    </h3>
                    <p className="max-w-[320px] text-sm text-muted-foreground">
                      {activeMainTab === "studio"
                        ? "Upload a reference and add an instruction on the left, then hit Generate."
                        : "Sync ads from Meta or your uploads to power on-brand generation."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* AD DETAILS MODE — Clean, compact layout */}
          {currentTabState.mode === "ad-details" && activeMainTab === "top-ads" && (
            <div className="flex-1 flex flex-col animate-in fade-in duration-300 min-h-full">
              {/* Step Header */}
                 <div className="px-3 md:px-6 py-2 md:py-3 border-b border-border bg-background/90 backdrop-blur-xl sticky top-0 z-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-4">
                  <button 
                    onClick={() => cancelProcess()}
                    className="p-1.5 rounded-lg bg-muted border border-border hover:bg-muted/80 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 text-foreground" />
                  </button>
                  
                  <div className="flex items-center gap-1 overflow-x-auto shrink min-w-0">
                    {['aspects', 'generate', 'results'].map((step, i) => (
                      <React.Fragment key={step}>
                        {i > 0 && <div className="w-4 h-px bg-white/10 shrink-0" />}
                        <button
                          disabled={step === 'results' && !currentTabState.result}
                          onClick={() => setTopAdsStep(step as TopAdsStep)}
                          className={cn(
                            "flex items-center gap-1 text-[9px] md:text-[10px] font-semibold uppercase tracking-wider transition-all disabled:opacity-30 shrink-0",
                            topAdsStep === step ? "text-primary" : "text-muted-foreground"
                          )}
                        >
                          <span className={cn("w-4 h-4 md:w-5 md:h-5 rounded-md flex items-center justify-center text-[8px] md:text-[9px] border transition-all shrink-0", topAdsStep === step ? "bg-primary border-primary text-primary-foreground" : "bg-muted border-border")}>{i + 1}</span>
                          <span className="hidden sm:inline">{step === 'aspects' ? 'Aspects' : step === 'generate' ? 'Generate' : 'Results'}</span>
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {/* MOBILE HEADER 'NEXT' BUTTON - Visible immediately on load */}
                  {topAdsStep === 'aspects' && (
                    <button
                      onClick={() => setTopAdsStep('generate')}
                      className="lg:hidden bg-sky-600 text-white px-4 py-1.5 rounded-lg font-black text-[10px] uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all shadow-lg border border-sky-400/30"
                    >
                      Next <ArrowRight className="size-3" />
                    </button>
                  )}
                  {selectedIds.length > 1 && (
                    <div className="hidden lg:flex items-center gap-1 mr-2">
                      {selectedIds.map(id => (
                        <button 
                          key={id} 
                          onClick={() => {
                            const ad = creatives.find(c => c.adId === id)
                            if (ad) handleAdCardClick(ad)
                          }}
                          className={cn(
                            "w-7 h-7 rounded-md overflow-hidden border transition-all shrink-0 hover:scale-105",
                            currentPreviewId === id ? "border-sky-500" : "border-border opacity-50 hover:opacity-100"
                          )}
                        >
                          <img src={creatives.find(c => c.adId === id)?.thumbnailUrl} className="w-full h-full object-cover" alt="" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="text-[10px] font-semibold text-sky-400 bg-sky-500/8 px-3 py-1 rounded-full border border-sky-500/15">
                    {selectedIds.length} Locked
                  </div>
                </div>
              </div>

              <div className="flex-1 p-3 md:p-6 overflow-y-auto custom-scrollbar">
                {/* ASPECTS STEP */}
                {topAdsStep === 'aspects' && currentPreviewId && fullData[currentPreviewId] && (
                  <div className="animate-in fade-in slide-in-from-bottom-2 duration-500 max-w-5xl mx-auto w-full space-y-4 pb-4">
                    
                    {/* Compact Card */}
                    <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                      <div className="flex flex-col sm:flex-row gap-0">
                        {/* Image */}
                        <div 
                          className="w-full h-36 sm:w-[180px] sm:h-auto shrink-0 relative overflow-hidden border-b sm:border-b-0 sm:border-r border-border group cursor-pointer" 
                          onClick={() => setPreviewImagePopup({ 
                            url: fullData[currentPreviewId].thumbnailUrl, 
                            title: fullData[currentPreviewId].adName 
                          })}
                        >
                          <img src={fullData[currentPreviewId].thumbnailUrl} className="w-full h-full object-cover" alt="" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
                          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all text-white pointer-events-none">
                             <Eye className="w-5 h-5" />
                          </div>
                          <div 
                            onClick={() => toggleAdSelection(currentPreviewId)}
                            className={cn(
                              "absolute bottom-2 left-2 right-2 py-1.5 rounded-md text-[9px] font-semibold flex items-center justify-center gap-1 transition-all border backdrop-blur-md cursor-pointer active:scale-95 group/sel",
                              selectedIds.includes(currentPreviewId) 
                                ? "bg-sky-600 border-sky-400 text-white shadow-lg shadow-sky-500/20" 
                                : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                            )}
                          >
                            {selectedIds.includes(currentPreviewId) ? "Selected" : "Select"}
                            <CheckCircle2 className={cn("w-3 h-3 transition-opacity", selectedIds.includes(currentPreviewId) ? "opacity-100" : "opacity-40 group-hover/sel:opacity-70")} />
                          </div>
                        </div>

                        {/* Info */}
                        <div className="flex-1 p-5 space-y-4 min-w-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <h2 className="text-sm font-bold text-white truncate" title={fullData[currentPreviewId].adName}>
                                {fullData[currentPreviewId].adName || "Unnamed Ad"}
                              </h2>
                              <div className="flex items-center gap-3 mt-1.5">
                                <div className="text-[10px] text-muted-foreground">
                                  CTR: <span className="text-foreground font-semibold">{((Number(fullData[currentPreviewId].ctr) || 0) * 100).toFixed(2)}%</span>
                                </div>
                                <div className="w-px h-3 bg-border" />
                                <div className="text-[10px] text-muted-foreground">
                                  Score: <span className="text-primary font-semibold font-mono">{fullData[currentPreviewId].compositeRating || '—'}</span>
                                </div>
                              </div>
                            </div>
                            <div className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/15">
                              <span className="text-[9px] font-semibold text-sky-400">Verified</span>
                            </div>
                          </div>

                          {fullData[currentPreviewId].verdictSummary && (
                            <div className="p-3 rounded-lg bg-white/[0.02] border border-white/[0.04] flex gap-2.5 items-start">
                              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                              <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">{fullData[currentPreviewId].verdictSummary}</p>
                            </div>
                          )}

                          {fullData[currentPreviewId].keyInsight && (
                            <div className="p-3 rounded-lg bg-white/[0.02] border border-white/[0.04] flex gap-2.5 items-start">
                              <Lightbulb className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                              <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2">{fullData[currentPreviewId].keyInsight}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Analysis Tabs */}
                    <div className="bg-card border border-border rounded-xl p-4 md:p-5 shadow-sm overflow-hidden">
                      <Tabs defaultValue="highlights" className="w-full">
                        <TabsList className="bg-muted p-0.5 rounded-xl h-auto w-full flex flex-nowrap overflow-x-auto custom-scrollbar gap-0.5 mb-5 border border-border justify-start">
                          <TabsTrigger value="highlights" className="flex-1 min-w-[100px] text-[10px] font-semibold uppercase tracking-wide rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm transition-all py-2.5">DNA Points</TabsTrigger>
                          <TabsTrigger value="aida" className="flex-1 min-w-[80px] text-[10px] font-semibold uppercase tracking-wide rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm transition-all py-2.5">AIDA</TabsTrigger>
                          <TabsTrigger value="neural" className="flex-1 min-w-[100px] text-[10px] font-semibold uppercase tracking-wide rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm transition-all py-2.5">Psychology</TabsTrigger>
                          <TabsTrigger value="insights" className="flex-1 min-w-[80px] text-[10px] font-semibold uppercase tracking-wide rounded-lg data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm transition-all py-2.5">Insights</TabsTrigger>
                        </TabsList>
                             
                        <TabsContent value="highlights" className="space-y-2 outline-none">
                          <div className="flex items-center justify-between mb-3 px-1">
                            <h4 className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wider">DNA: Winning Elements</h4>
                            <span className="text-[10px] text-muted-foreground">Toggle to include in brief</span>
                          </div>
                          {(fullData[currentPreviewId]?.whatWorks || []).map((item: string, i: number) => (
                            <div 
                              key={i} 
                              onClick={() => toggleAspect(currentPreviewId, "whatWorks", i)}
                              className={cn(
                                "flex items-start gap-3 p-3 rounded-lg border transition-all cursor-pointer",
                                selectedAspects[currentPreviewId]?.whatWorks?.includes(i) 
                                 ? "bg-emerald-500/8 border-emerald-500/20 text-foreground" 
                                 : "bg-muted/30 border-border text-muted-foreground hover:border-primary/20"
                              )}
                            >
                               <div className={cn("w-5 h-5 mt-0.5 rounded-md border flex items-center justify-center shrink-0 transition-all", selectedAspects[currentPreviewId]?.whatWorks?.includes(i) ? "bg-emerald-500 border-emerald-500" : "bg-white/5 border-white/[0.08]")}>
                                 <CheckCircle2 className={cn("w-3 h-3 text-white", selectedAspects[currentPreviewId]?.whatWorks?.includes(i) ? "block" : "hidden")} />
                               </div>
                               <span className="text-[12px] leading-relaxed font-medium">{item}</span>
                            </div>
                          ))}
                        </TabsContent>
                        
                        <TabsContent value="aida" className="space-y-3 outline-none">
                          <div className="flex items-center justify-between mb-1 px-1">
                            <h4 className="text-[10px] font-semibold text-sky-400 uppercase tracking-wider">AIDA Framework Flow</h4>
                            <span className="text-[10px] text-muted-foreground">Select to include in strategy</span>
                          </div>
                          {Object.entries(fullData[currentPreviewId]?.aida || {}).map(([key, val]: any) => (
                            <div 
                              key={key} 
                              onClick={() => toggleAspect(currentPreviewId, "aida", key)}
                              className={cn(
                                "p-4 rounded-xl border transition-all cursor-pointer group/aida",
                                selectedAspects[currentPreviewId]?.aida?.includes(key)
                                  ? "bg-sky-500/8 border-sky-500/20"
                                  : "bg-muted/20 border-border text-muted-foreground hover:border-sky-500/20"
                              )}
                            >
                              <div className="flex justify-between items-center mb-3">
                                <div className="flex items-center gap-2.5">
                                  <div className={cn("w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all", selectedAspects[currentPreviewId]?.aida?.includes(key) ? "bg-sky-500 border-sky-500" : "bg-white/5 border-white/[0.08]")}>
                                    <CheckCircle2 className={cn("w-2.5 h-2.5 text-white", selectedAspects[currentPreviewId]?.aida?.includes(key) ? "block" : "hidden")} />
                                  </div>
                                  <span className={cn("text-[11px] font-bold uppercase tracking-wider", selectedAspects[currentPreviewId]?.aida?.includes(key) ? "text-sky-400" : "text-muted-foreground group-hover/aida:text-muted-foreground")}>{key}</span>
                                </div>
                                <div className="flex items-center gap-3">
                                  <div className="w-24 sm:w-32 h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <div className="h-full bg-sky-500 rounded-full" style={{ width: `${(val.score || 0)*10}%` }} />
                                  </div>
                                  <span className="text-xs font-bold font-mono text-sky-400">{val.score}/10</span>
                                </div>
                              </div>
                              <p className={cn("text-[11px] leading-relaxed", selectedAspects[currentPreviewId]?.aida?.includes(key) ? "text-foreground/80 font-medium" : "text-muted-foreground")}>{val.analysis || "Analysis pending."}</p>
                            </div>
                          ))}
                        </TabsContent>

                        <TabsContent value="neural" className="grid grid-cols-1 sm:grid-cols-2 gap-3 outline-none">
                          <div className="col-span-full flex items-center justify-between mb-1 px-1">
                            <h4 className="text-[10px] font-semibold text-purple-400 uppercase tracking-wider">Neural & Psychological Context</h4>
                            <span className="text-[10px] text-muted-foreground">Select to influence tone</span>
                          </div>
                          {Object.entries(fullData[currentPreviewId]?.psychology || {}).map(([key, val]: any) => (
                            <div 
                              key={key} 
                              onClick={() => toggleAspect(currentPreviewId, "psychology", key)}
                              className={cn(
                                "p-4 rounded-xl border transition-all cursor-pointer",
                                selectedAspects[currentPreviewId]?.psychology?.includes(key)
                                 ? "bg-purple-500/8 border-purple-500/20 text-foreground"
                                 : "bg-muted/20 border-border text-muted-foreground hover:border-primary/20"
                              )}
                            >
                              <div className="flex justify-between items-center mb-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wide">{key.replace(/([A-Z])/g, ' $1')}</span>
                                <Badge className={cn("text-[9px] font-semibold px-2 py-0.5 rounded-full", val.present ? "text-purple-400 border-purple-400/30 bg-purple-400/8" : "text-foreground/80 border-zinc-700/30")}>{val.strength || 'N/A'}</Badge>
                              </div>
                              <p className="text-[11px] leading-relaxed text-muted-foreground">{val.evidence || 'Not detected.'}</p>
                            </div>
                          ))}
                        </TabsContent>
                        
                        <TabsContent value="insights" className="space-y-3 outline-none">
                          <div className="flex items-center justify-between mb-1 px-1">
                            <h4 className="text-[10px] font-semibold text-amber-500 uppercase tracking-wider">Growth Recommendations</h4>
                            <span className="text-[10px] text-muted-foreground">Select to imply in creation</span>
                          </div>
                          {(fullData[currentPreviewId]?.recommendations || []).map((rec: string, i: number) => (
                            <div 
                              key={i} 
                              onClick={() => toggleAspect(currentPreviewId, "recommendations", i)}
                              className={cn(
                                "p-4 rounded-xl border transition-all cursor-pointer flex items-start gap-4 grow",
                                selectedAspects[currentPreviewId]?.recommendations?.includes(i)
                                  ? "bg-amber-500/8 border-amber-500/20 shadow-[0_0_20px_rgba(245,158,11,0.05)]"
                                  : "bg-muted/20 border-border text-muted-foreground hover:border-amber-500/20"
                              )}
                            >
                              <div className={cn("w-5 h-5 mt-0.5 rounded-lg flex items-center justify-center shrink-0 transition-all", selectedAspects[currentPreviewId]?.recommendations?.includes(i) ? "bg-amber-500 text-white" : "bg-amber-500/10 text-amber-500/40")}>
                                {selectedAspects[currentPreviewId]?.recommendations?.includes(i) ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-4 h-4" />}
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className={cn("text-[10px] font-bold uppercase tracking-wider", selectedAspects[currentPreviewId]?.recommendations?.includes(i) ? "text-amber-500" : "text-amber-500/40")}>Recommendation #{i+1}</span>
                                  {selectedAspects[currentPreviewId]?.recommendations?.includes(i) && <span className="text-[9px] font-bold bg-amber-500 text-white px-1.5 py-px rounded flex items-center gap-1 uppercase tracking-tighter">Applied</span>}
                                </div>
                                <p className={cn("text-[12px] leading-relaxed", selectedAspects[currentPreviewId]?.recommendations?.includes(i) ? "text-foreground font-medium" : "text-muted-foreground")}>{rec}</p>
                              </div>
                            </div>
                          ))}
                        </TabsContent>
                      </Tabs>
                    </div>

                    {/* Next Step Button — fixed floating at bottom on mobile, inline on desktop */}
                    <div className="flex justify-end pt-6 pb-4">
                      <Button
                        size="lg"
                        disabled={selectedIds.length === 0}
                        onClick={() => setTopAdsStep('generate')}
                        className="font-semibold gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        Next: Configure Generation <ArrowRight className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {/* GENERATE STEP */}
                {topAdsStep === 'generate' && (
                  <div className="max-w-3xl mx-auto w-full animate-in fade-in slide-in-from-bottom-4 duration-500 pb-16 space-y-6">
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-sky-400 uppercase tracking-widest">
                        <Settings2 className="w-3 h-3" /> Step 02: Configuration
                      </div>
                      <h2 className="text-2xl font-bold text-foreground">Generation Options</h2>
                      <p className="text-[11px] text-muted-foreground">Configure the parameters for your new creative.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Ad Type</span>
                        <select 
                          className="w-full h-11 bg-muted/20 border border-border rounded-lg px-4 text-[12px] font-medium text-foreground focus:ring-1 focus:ring-primary/30 outline-none transition-all appearance-none"
                          onChange={(e) => updateTabState('top-ads', { generationOptions: { ...currentTabState.generationOptions, adType: e.target.value } })}
                        >
                           <option value="Trading Challenge">Trading Challenge</option>
                           <option value="Limited Time Offer">Limited Time Offer</option>
                           <option value="Branding/Logo Focus">Branding/Logo Focus</option>
                           <option value="Social Proof Showcase">Social Proof Showcase</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Quality Tier</span>
                        <select 
                          className="w-full h-11 bg-muted/20 border border-border rounded-lg px-4 text-[12px] font-medium text-foreground focus:ring-1 focus:ring-primary/30 outline-none transition-all appearance-none"
                          onChange={(e) => updateTabState('top-ads', { generationOptions: { ...currentTabState.generationOptions, tier: e.target.value } })}
                        >
                           <option value="pro">HD (Pro)</option>
                           <option value="standard">Standard</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Target Audience</span>
                        <textarea 
                           placeholder="e.g. Failed traders looking for fair prop firm"
                           className="w-full h-20 bg-muted/20 border border-border rounded-lg p-4 text-[12px] font-medium text-foreground focus:ring-1 focus:ring-primary/30 outline-none transition-all placeholder:opacity-30 resize-none [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
                           onChange={(e) => updateTabState('top-ads', { prompt: e.target.value })}
                           value={currentTabState.prompt}
                        />
                      </div>
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Tone / Style Override</span>
                        <textarea 
                           placeholder="e.g. Bold, meme-friendly, trader-culture"
                           className="w-full h-20 bg-muted/20 border border-border rounded-lg p-4 text-[12px] font-medium text-foreground focus:ring-1 focus:ring-primary/30 outline-none transition-all placeholder:opacity-30 resize-none [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
                           value={currentTabState.generationOptions?.tone || ''}
                           onChange={(e) => updateTabState('top-ads', { generationOptions: { ...currentTabState.generationOptions, tone: e.target.value } })}
                        />
                      </div>
                    </div>

                    {/* Generate Button */}
                    <div className="flex items-center justify-between gap-4 pt-4 pb-4 border-t border-border">
                      <div>
                        <h3 className="text-sm font-bold text-foreground">Ready to Generate</h3>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{selectedIds.length} creatives · {Object.keys(selectedAspects).reduce((acc, k) => acc + (selectedAspects[k]?.whatWorks?.length || 0), 0)} aspects active</p>
                      </div>
                      <Button
                        size="lg"
                        onClick={() => handleGenerate()}
                        className="font-semibold gap-2 shrink-0 cursor-pointer"
                      >
                        Generate <Sparkles className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* LOADING MODE — Automation Pipeline Animation */}
          {currentTabState.mode === "loading" && (() => {
            const progress = currentTabState.progress;

            const stages = [
              { id: 'input',   label: 'Source Input',       sub: activeMainTab === 'top-ads' ? `${selectedIds.length} creative${selectedIds.length !== 1 ? 's' : ''} selected` : 'Prompt received', color: '#007aff', threshold: 0  },
              { id: 'extract', label: 'Pattern Extraction', sub: 'Analyzing winning elements',   color: '#8b5cf6', threshold: 20 },
              { id: 'brief',   label: 'Brief Generation',   sub: 'Synthesizing creative strategy',       color: '#06b6d4', threshold: 45 },
              { id: 'render',  label: 'Visual Rendering',   sub: 'Generating image assets',      color: '#10b981', threshold: 70 },
              { id: 'output',  label: 'Output Ready',       sub: 'Packaging creative',           color: '#f59e0b', threshold: 92 },
            ];

            const activeIdx   = stages.reduce((acc: number, s: any, i: number) => progress >= s.threshold ? i : acc, 0);
            const activeStage = stages[activeIdx];

            const iconPaths: Record<string, string> = {
              input:   'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
              extract: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
              brief:   'M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z',
              render:  'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z',
              output:  'M5 13l4 4L19 7',
            };

            return (
            <div className="flex-1 flex flex-col items-center justify-start pt-12 md:pt-20 relative p-4 md:p-8 animate-in fade-in duration-500 overflow-hidden bg-background h-full">

              {/* Ambient background */}
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute inset-0 opacity-[0.05] dark:opacity-[0.025]"
                  style={{ backgroundImage: 'linear-gradient(var(--border) 1px,transparent 1px),linear-gradient(90deg,var(--border) 1px,transparent 1px)', backgroundSize: '48px 48px' }} />
                <div className="absolute inset-0 transition-all duration-[1200ms]"
                  style={{ background: `radial-gradient(ellipse 80% 60% at 50% 40%, ${activeStage.color}12, transparent 70%)` }} />
                <div className="absolute top-1/4 left-1/3 w-64 h-64 rounded-full blur-[120px] transition-all duration-[1200ms]"
                  style={{ background: activeStage.color, opacity: 0.05 }} />
              </div>

              <div className="relative w-full max-w-3xl flex flex-col items-center gap-5 md:gap-6 animate-in fade-in zoom-in-98 duration-700">

                {/* Header */}
                <div className="text-center space-y-2">
                  <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border mb-1 transition-all duration-700"
                    style={{ background: `${activeStage.color}10`, borderColor: `${activeStage.color}30` }}>
                    <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: activeStage.color }} />
                    <span className="text-xs font-medium uppercase tracking-wider transition-colors duration-700" style={{ color: activeStage.color }}>
                      Holaprime Creative Engine · Active
                    </span>
                  </div>
                  <h2 className="text-sm md:text-xl font-black text-foreground uppercase tracking-tight">{activeStage.label}</h2>
                  <p className="text-[11px] font-medium transition-all duration-700 opacity-70" style={{ color: activeStage.color }}>{activeStage.sub}</p>
                </div>

                {/* Pipeline */}
                <div className="w-full relative">
                  {/* SVG connector lines — height responsive */}
                  <svg className="absolute top-0 left-0 w-full pointer-events-none" height="40" style={{ zIndex: 0 }} preserveAspectRatio="none">
                    {stages.map((_: any, i: number) => {
                      if (i >= stages.length - 1) return null;
                      const segW = 100 / (stages.length - 1);
                      const x1 = i * segW + segW * 0.12;
                      const x2 = (i + 1) * segW - segW * 0.12;
                      const y = 28;
                      const done   = i < activeIdx;
                      const active = i === activeIdx;
                      return (
                        <g key={i}>
                          <line x1={`${x1}%`} y1={y} x2={`${x2}%`} y2={y} stroke="currentColor" className="text-muted-foreground/20" strokeWidth="1" strokeDasharray="3 3" />
                          {done && (
                            <>
                              <defs>
                                <linearGradient id={`lg${i}`} x1="0%" y1="0%" x2="100%" y2="0%">
                                  <stop offset="0%" stopColor={stages[i].color} stopOpacity="0.7" />
                                  <stop offset="100%" stopColor={stages[i + 1].color} stopOpacity="0.7" />
                                </linearGradient>
                              </defs>
                              <line x1={`${x1}%`} y1={y} x2={`${x2}%`} y2={y} stroke={`url(#lg${i})`} strokeWidth="1.5" />
                            </>
                          )}
                          {active && (
                            <>
                              <line x1={`${x1}%`} y1={y} x2={`${x2}%`} y2={y} stroke={stages[i].color} strokeWidth="1" strokeOpacity="0.35" />
                              <line x1={`${x1}%`} y1={y} x2={`${x2}%`} y2={y}
                                stroke={stages[i].color} strokeWidth="2" strokeOpacity="0.2"
                                strokeDasharray="4 7" strokeLinecap="round"
                                style={{ animation: 'dashFlow 0.9s linear infinite' }} />
                            </>
                          )}
                        </g>
                      );
                    })}
                  </svg>

                  {/* Nodes */}
                  <div className="flex items-start justify-between pt-0" style={{ zIndex: 1, position: 'relative', marginTop: 0 }}>
                    {stages.map((stage: any, i: number) => {
                      const isDone   = i < activeIdx;
                      const isActive = i === activeIdx;
                      const col = isDone || isActive ? stage.color : 'hsl(var(--muted-foreground)/.5)';

                      return (
                        <div key={stage.id} className="flex flex-col items-center gap-1 md:gap-3" style={{ width: '20%' }}>
                          <div className="relative flex items-center justify-center">
                            {isActive && <div className="absolute w-10 md:w-20 h-10 md:h-20 rounded-full animate-ping" style={{ background: `${stage.color}06`, border: `1px solid ${stage.color}20` }} />}
                            {isActive && <div className="absolute w-8 md:w-16 h-8 md:h-16 rounded-full animate-pulse" style={{ background: `${stage.color}0c`, border: `1px solid ${stage.color}30` }} />}
                            {isDone   && <div className="absolute w-7 md:w-14 h-7 md:h-14 rounded-full" style={{ border: `1px solid ${stage.color}25` }} />}

                            {/* Main node */}
                            <div className="w-8 h-8 md:w-12 md:h-12 rounded-full flex items-center justify-center relative transition-all duration-700"
                              style={{
                                background: isDone ? `linear-gradient(135deg, ${stage.color}22, ${stage.color}0a)`
                                  : isActive ? `linear-gradient(135deg, ${stage.color}30, ${stage.color}10)`
                                  : 'hsl(var(--muted))',
                                border: `2px solid ${isDone ? stage.color + '80' : isActive ? stage.color : 'rgba(100,100,100,0.25)'}`,
                                boxShadow: isActive ? `0 0 0 3px ${stage.color}18, 0 0 30px ${stage.color}35` : isDone ? `0 0 12px ${stage.color}22` : 'none',
                                color: col, zIndex: 10,
                              }}>
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 md:w-5 md:h-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                {isDone
                                  ? <polyline points="20 6 9 17 4 12" strokeWidth="2.5" />
                                  : <path d={iconPaths[stage.id] || ''} />
                                }
                              </svg>
                            </div>

                            {/* Spinning arc for active */}
                            {isActive && (
                              <svg className="absolute w-[28px] h-[28px] md:w-[60px] md:h-[60px]" viewBox="0 0 60 60"
                                style={{ animation: 'spinRing 2s linear infinite', position: 'absolute' }}>
                                <circle cx="30" cy="30" r="28" fill="none"
                                  stroke={stage.color} strokeWidth="2" strokeOpacity="0.6"
                                  strokeDasharray="44 132" strokeLinecap="round" />
                              </svg>
                            )}
                          </div>

                          <div className="text-center space-y-0.5 max-w-[40px] md:max-w-none">
                            <p className="text-[6px] md:text-[9px] font-bold uppercase tracking-tight md:tracking-wider leading-tight transition-colors duration-500 break-words"
                              style={{ color: isDone ? stage.color : isActive ? 'var(--foreground)' : 'currentColor', opacity: (!isDone && !isActive) ? 0.7 : 1 }}>
                              {stage.label.split(' ')[0]}
                            </p>
                            {isActive && (
                              <div className="flex justify-center gap-[2px] md:gap-[3px]">
                                {[0, 110, 220].map((d: number) => (
                                  <div key={d} className="w-[2px] h-[2px] md:w-[3px] md:h-[3px] rounded-full animate-bounce"
                                    style={{ background: stage.color, animationDelay: `${d}ms` }} />
                                ))}
                              </div>
                            )}
                            {isDone && <div className="text-[6px] md:text-[8px] font-semibold" style={{ color: stage.color + '70' }}>done</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-3 gap-2 md:gap-4 w-full">
                  {[
                    { label: 'Sources',  value: activeMainTab === 'top-ads' ? String(selectedIds.length) : '—', sub: activeMainTab === 'top-ads' ? 'creatives' : 'prompt', color: '#007aff' },
                    { label: 'Stage',    value: `${activeIdx + 1}`,  sub: 'of 5 steps',    color: activeStage.color },
                    { label: 'Progress', value: `${Math.floor(progress)}%`, sub: 'complete', color: '#10b981' },
                  ].map((s: any) => (
                    <div key={s.label} className="p-2 md:p-4 rounded-xl md:rounded-md text-center transition-all duration-700 backdrop-blur-md shadow-sm bg-zinc-100/80 border border-border/50 dark:bg-white/[0.02] dark:border-white/[0.04]"
                      style={{ boxShadow: `0 8px 32px 0 rgba(0,0,0,0.03)` }}>
                      <div className="text-[7px] md:text-[9px] font-bold uppercase tracking-widest mb-1 md:mb-1.5" style={{ color: s.color, opacity: 0.7 }}>{s.label}</div>
                      <div className="text-lg md:text-2xl font-black font-mono" style={{ color: s.color }}>{s.value}</div>
                      <div className="text-[7px] md:text-[9px] mt-0.5" style={{ color: s.color, opacity: 0.5 }}>{s.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Progress bar */}
                <div className="w-full space-y-2.5">
                  <div className="w-full h-1.5 rounded-full overflow-hidden bg-muted/30 border border-border/50">
                    <div className="h-full rounded-full relative overflow-hidden transition-all duration-500 ease-out"
                      style={{ width: `${progress}%`, background: `linear-gradient(90deg, #1d4ed8, ${activeStage.color}, #06b6d4)` }}>
                      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                        style={{ animation: 'shimmerBar 1.2s ease-in-out infinite' }} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={cn("w-1.5 h-1.5 rounded-full bg-sky-500", pausedTabsRef.current.has(activeMainTab) ? "opacity-50" : "animate-pulse")} />
                      <span className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground/60">
                        {pausedTabsRef.current.has(activeMainTab) ? 'Pipeline Paused' : 'Processing pipeline'}
                      </span>
                    </div>

                    <div className="flex items-center gap-4">
                      <button 
                        onClick={() => {
                          if (pausedTabsRef.current.has(activeMainTab)) {
                            pausedTabsRef.current.delete(activeMainTab)
                          } else {
                            pausedTabsRef.current.add(activeMainTab)
                          }
                          forceUpdate({})
                        }}
                        className="text-[9px] font-bold uppercase tracking-widest flex items-center gap-1.5 transition-all hover:text-sky-500 text-muted-foreground/60 px-2 py-1 rounded-md hover:bg-muted/50 border border-transparent hover:border-border"
                      >
                        {pausedTabsRef.current.has(activeMainTab) ? (
                          <><Play className="w-3 h-3" /> Resume</>
                        ) : (
                          <><Pause className="w-3 h-3" /> Pause</>
                        )}
                      </button>

                      <button onClick={cancelProcess}
                        className="text-[9px] font-bold uppercase tracking-widest flex items-center gap-1.5 transition-all hover:text-red-500 text-muted-foreground/60 px-2 py-1 rounded-md hover:bg-muted/50 border border-transparent hover:border-border"
                      >
                        <X className="w-3 h-3" /> Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <style dangerouslySetInnerHTML={{__html: `
                @keyframes spinRing { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
                @keyframes dashFlow { from{stroke-dashoffset:0} to{stroke-dashoffset:-20} }
                @keyframes shimmerBar { 0%{transform:translateX(-200%)} 100%{transform:translateX(600%)} }
              `}} />
            </div>
            );
          })()}

          {/* COMPLETE MODE — Image Viewport */}
          {currentTabState.mode === "complete" && currentTabState.result && (() => {
            const r = currentTabState.result;
            const variants = r.variants || [];
            const hasVariants = variants.length > 1;
            const activeVariant = hasVariants ? variants[selectedVariantIdx] || variants[0] : null;
            const displayImageUrl = activeVariant?.imageUrl || r.imageUrl;

            // Resolve all possible result shapes from different API paths
            const headline = r.copywriting?.headline?.primary || r.metaAd?.headline || r.creativeConcept?.title || "Creative Generated";
            const bodyText = r.copywriting?.body?.primary 
              || r.metaAd?.primaryText 
              || r.copywriting?.body?.variations?.[0]
              || r.psychologyBlueprint?.emotionalJourney
              || r.creativeConcept?.rationale
              || "Your Holaprime creative has been generated based on the selected winning patterns and prompt.";
            const ctaText = r.copywriting?.cta?.primary || r.metaAd?.cta || "";
            const hookText = r.copywriting?.hookText || "";
            // Resolve the best real vision scorer score from variants
            const variantScore = activeVariant?.score?.overall || null;
            const score = variantScore || r.creativeConcept?.targetScore || r.targetScore || "8.5";
            const tier = r.creativeConcept?.performanceTier || r.performanceTier || "PREMIUM";
            const isImprovement = activeMainTab === 'top-ads' && r.sourceAdIds;
            const improvementSummary = r.creativeConcept?.improvementSummary;

            const handleCopyText = () => {
              const fullCopy = [headline, bodyText, ctaText, hookText].filter(Boolean).join("\n\n");
              navigator.clipboard.writeText(fullCopy);
              setCopiedText(true);
              setTimeout(() => setCopiedText(false), 3500);
            };

            const handleExport = async () => {
              const exportUrl = displayImageUrl;
              if (!exportUrl) {
                toast.info("No image to export");
                return;
              }
              try {
                if (exportUrl.startsWith('data:')) {
                  const a = document.createElement('a');
                  a.href = exportUrl;
                  a.download = `holaprime-creative-${activeVariant?.id || 'output'}-${Date.now()}.png`;
                  a.click();
                } else {
                  const resp = await fetch(exportUrl);
                  const blob = await resp.blob();
                  const blobUrl = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = blobUrl;
                  a.download = `holaprime-creative-${activeVariant?.id || 'output'}-${Date.now()}.png`;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
                }
                toast.success("Creative downloaded!");
              } catch {
                window.open(exportUrl);
              }
            };

            return (
            <div className="flex-1 flex flex-col animate-in zoom-in-95 duration-700 overflow-hidden min-h-0">

               {/* Variant selector bar with scores */}
               {hasVariants && (
                 <div className="shrink-0 border-b border-border">
                   <div className="flex items-center gap-1 px-3 py-2 overflow-x-auto">
                     {variants.map((v: any, idx: number) => (
                       <div key={v.id} className="shrink-0 flex items-center gap-0.5">
                         <button
                           onClick={() => setSelectedVariantIdx(idx)}
                           className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${
                             idx === selectedVariantIdx
                               ? 'bg-primary text-primary-foreground shadow-sm'
                               : 'bg-background text-muted-foreground hover:text-foreground hover:bg-muted border border-border'
                           }`}
                         >
                           <span className={`w-1.5 h-1.5 rounded-full ${v.imageUrl ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                           <span>{v.label || `Variant ${idx + 1}`}</span>
                           {v.score?.overall && (
                             <span className={`ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                               v.score.overall >= 8 ? 'bg-emerald-500/20 text-emerald-500' :
                               v.score.overall >= 4 ? 'bg-sky-500/20 text-sky-500' :
                               'bg-rose-500/20 text-rose-500'
                             }`}>{v.score.overall}/10</span>
                           )}
                         </button>
                         {/* Like/Dislike Feedback */}
                         {v.imageUrl && (
                           <div className="flex items-center gap-0.5 ml-0.5">
                             <button
                               onClick={(e) => { e.stopPropagation(); handleFeedback({ id: v.id, role: 'assistant', result: currentTabState.result } as ChatMessage, 'like') }}
                               className={cn(
                                 "w-6 h-6 rounded-md flex items-center justify-center transition-all active:scale-90",
                                 feedbackState[v.id] === 'like'
                                   ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                                   : "text-muted-foreground hover:text-emerald-400 hover:bg-emerald-500/10"
                               )}
                               title="Like — more like this"
                             >
                               <ThumbsUp className="w-3 h-3" />
                             </button>
                             <button
                               onClick={(e) => { e.stopPropagation(); handleFeedback({ id: v.id, role: 'assistant', result: currentTabState.result } as ChatMessage, 'dislike') }}
                               className={cn(
                                 "w-6 h-6 rounded-md flex items-center justify-center transition-all active:scale-90",
                                 feedbackState[v.id] === 'dislike'
                                   ? "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                                   : "text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10"
                               )}
                               title="Dislike — avoid this style"
                             >
                               <ThumbsDown className="w-3 h-3" />
                             </button>
                           </div>
                         )}
                       </div>
                     ))}
                     {/* Learning indicator */}
                     {isLearning && (
                       <div className="shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-full bg-purple-500/10 border border-purple-500/20 animate-in fade-in slide-in-from-right-2 duration-300">
                         <Brain className="w-3 h-3 text-purple-400 animate-pulse" />
                         <span className="text-[9px] font-semibold text-purple-400">Learning your style...</span>
                       </div>
                     )}
                   </div>
                   {/* Score details for active variant — 11 dimensions grouped */}
                   {activeVariant?.score && (
                     <div className="flex items-center gap-2 px-3 py-1.5 bg-muted/30 text-[9px] text-muted-foreground overflow-x-auto">
                       {/* Content */}
                       <span className="text-[8px] font-bold text-sky-400/50 uppercase shrink-0">Content</span>
                       <span className="flex items-center gap-1 shrink-0">Text <span className="font-bold text-foreground">{activeVariant.score.textAccuracy}/10</span></span>
                       {activeVariant.score.messageClarity != null && (
                         <span className="flex items-center gap-1 shrink-0">Clarity <span className="font-bold text-foreground">{activeVariant.score.messageClarity}/10</span></span>
                       )}
                       <span className="w-px h-3 bg-border shrink-0" />
                       {/* Design */}
                       <span className="text-[8px] font-bold text-purple-400/50 uppercase shrink-0">Design</span>
                       <span className="flex items-center gap-1 shrink-0">Layout <span className="font-bold text-foreground">{activeVariant.score.layoutQuality}/10</span></span>
                       {activeVariant.score.gridAlignment != null && (
                         <span className="flex items-center gap-1 shrink-0">Grid <span className="font-bold text-foreground">{activeVariant.score.gridAlignment}/10</span></span>
                       )}
                       {activeVariant.score.typographyPairing != null && (
                         <span className="flex items-center gap-1 shrink-0">Type <span className="font-bold text-foreground">{activeVariant.score.typographyPairing}/10</span></span>
                       )}
                       {activeVariant.score.visualBalance != null && (
                         <span className="flex items-center gap-1 shrink-0">Balance <span className="font-bold text-foreground">{activeVariant.score.visualBalance}/10</span></span>
                       )}
                       {activeVariant.score.whitespaceUsage != null && (
                         <span className="flex items-center gap-1 shrink-0">Space <span className="font-bold text-foreground">{activeVariant.score.whitespaceUsage}/10</span></span>
                       )}
                       <span className="w-px h-3 bg-border shrink-0" />
                       {/* Color & Brand */}
                       <span className="text-[8px] font-bold text-amber-400/50 uppercase shrink-0">Color</span>
                       {activeVariant.score.colorHarmony != null && (
                         <span className="flex items-center gap-1 shrink-0">Harmony <span className="font-bold text-foreground">{activeVariant.score.colorHarmony}/10</span></span>
                       )}
                       <span className="flex items-center gap-1 shrink-0">Brand <span className="font-bold text-foreground">{activeVariant.score.brandCompliance}/10</span></span>
                       <span className="w-px h-3 bg-border shrink-0" />
                       {/* Impact */}
                       <span className="text-[8px] font-bold text-emerald-400/50 uppercase shrink-0">Impact</span>
                       <span className="flex items-center gap-1 shrink-0">Psych <span className="font-bold text-foreground">{activeVariant.score.psychologyScore}/10</span></span>
                       {activeVariant.score.creativityScore != null && (
                         <span className="flex items-center gap-1 shrink-0">Creative <span className="font-bold text-foreground">{activeVariant.score.creativityScore}/10</span></span>
                       )}
                       {activeVariant.score.innovativeness != null && (
                         <span className="flex items-center gap-1 shrink-0">Innov <span className={`font-bold ${activeVariant.score.innovativeness >= 7 ? 'text-emerald-400' : activeVariant.score.innovativeness >= 5 ? 'text-yellow-400' : 'text-red-400'}`}>{activeVariant.score.innovativeness}/10</span></span>
                       )}
                       {activeVariant.score.predictedCtr && (
                         <span className="flex items-center gap-1 shrink-0">CTR <span className="font-bold text-emerald-500">{activeVariant.score.predictedCtr}</span></span>
                       )}
                       {activeVariant.score.verdict && (
                         <span className="hidden md:block ml-auto italic truncate max-w-[250px] shrink-0">{activeVariant.score.verdict}</span>
                       )}
                     </div>
                   )}
                 </div>
               )}

               {/* Image area */}
               <div className="flex-1 relative group overflow-hidden bg-background flex items-center justify-center min-h-[180px] md:min-h-0">
                  {displayImageUrl ? (
                    <img src={displayImageUrl} className="w-full h-full object-contain transition-transform duration-[20s] group-hover:scale-105" alt="Creative" />
                  ) : (
                    <div className="flex flex-col items-center justify-center opacity-40 px-4">
                      <ImageIcon className="w-12 md:w-24 h-12 md:h-24 mb-2 md:mb-4 text-muted-foreground" />
                      <p className="text-xs font-semibold text-muted-foreground text-center">Image Generation / No Provider</p>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-transparent opacity-60 pointer-events-none" />

                  {/* V2 source badge — 2xl+ only */}
                  {isImprovement && selectedIds.length > 0 && (
                    <div className="hidden 2xl:flex absolute top-4 left-4 z-20 items-center gap-2 max-w-[300px] flex-wrap">
                      <div className="px-2.5 py-1.5 rounded-lg bg-black/70 backdrop-blur-xl border border-emerald-500/30 flex items-center gap-1.5 shrink-0">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-widest">V2 — Improved from source</span>
                      </div>
                      <div className="flex -space-x-2 shrink-0">
                        {selectedIds.slice(0, 3).map(id => (
                          <div key={id} className="w-7 h-7 rounded-md overflow-hidden border-2 border-emerald-500/40 shadow-md">
                            <img src={creatives.find(c => c.adId === id)?.thumbnailUrl} className="w-full h-full object-cover" alt="source" />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Clear button — visible on md+ AND mobile as a floating button */}
                  <div className="absolute top-4 right-4 z-20">
                    <button
                      onClick={() => {
                        updateTabState(activeMainTab, { result: null, mode: activeMainTab === 'top-ads' ? 'ad-details' : 'standby', progress: 0 });
                        if (activeMainTab === 'top-ads') setTopAdsStep('generate');
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/70 backdrop-blur-xl border border-border hover:bg-rose-500/25 hover:border-rose-400/50 transition-all shadow-sm"
                    >
                      <div className="w-4 h-4 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center">
                        <X className="w-2.5 h-2.5 text-rose-400" />
                      </div>
                      <span className="text-[10px] font-bold text-white/60 uppercase tracking-widest">Clear</span>
                    </button>
                  </div>

                  {/* Headline overlay — 2xl+ only */}
                  <div className="hidden 2xl:block absolute bottom-6 left-6 max-w-md space-y-1 pointer-events-none z-20">
                    <Badge className="bg-primary/10 border-primary/30 text-[9px] font-semibold px-3 py-1 rounded-full backdrop-blur-xl text-primary pointer-events-auto">
                      {isImprovement ? 'Version 2 — Improvement Based' : 'Generated Creative'}
                    </Badge>
                    <h2 className="text-2xl font-bold text-foreground drop-shadow-sm line-clamp-2">{headline}</h2>
                  </div>

                  {/* Action buttons — 2xl+ only overlay */}
                  <div className="hidden 2xl:flex absolute bottom-6 right-6 items-center gap-3 z-20">
                    <button
                      onClick={() => handleManualSave(r)}
                      disabled={isSaving || (activeVariant ? savedIds.has(activeVariant.id) : savedIds.has(r.id))}
                      className="px-5 py-2 bg-emerald-500 text-white rounded-lg font-semibold text-[11px] flex items-center justify-center min-w-[90px] gap-2 hover:opacity-90 transition-all disabled:opacity-50 shadow-md pointer-events-auto"
                    >
                      {isSaving ? (
                        <div className="flex items-center gap-0.5">Saving<span className="tracking-[0.2em] animate-pulse">...</span></div>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5" /> {(activeVariant ? savedIds.has(activeVariant.id) : savedIds.has(r.id)) ? "Saved" : "Save"}
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => { 
                        activeMainTab === "custom"
                          ? handleComposerGenerate()
                          : setRegenerateConfirm({ prompt: currentTabState.prompt, result: currentTabState.result, tab: activeMainTab })
                      }}
                      className="px-5 py-2 bg-primary text-primary-foreground rounded-lg font-semibold text-[11px] flex items-center gap-2 hover:opacity-90 transition-all font-sans shadow-md pointer-events-auto"
                    >
                      <Zap className="w-3.5 h-3.5" /> Regenerate
                    </button>
                    <button onClick={handleExport} className="px-5 py-2 bg-muted/80 backdrop-blur-md text-foreground border border-border rounded-lg font-semibold text-[11px] flex items-center gap-2 hover:bg-muted transition-all shadow-md pointer-events-auto">
                      <Download className="w-3.5 h-3.5" /> Export
                    </button>
                  </div>
                </div>

                {/* Mobile/Tablet action bar - BELOW image (visible on < 2xl) */}
                <div className="2xl:hidden flex flex-col gap-2 p-2 md:p-3 bg-background border-b border-border shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                      <Badge className="bg-primary/10 border-primary/30 text-[8px] font-semibold px-2 py-0.5 rounded-full text-primary shrink-0">
                        {isImprovement ? 'V2' : 'Gen'}
                      </Badge>
                      <h2 className="text-xs md:text-sm font-bold text-foreground truncate">{headline}</h2>
                    </div>
                    <div className="flex items-center gap-2">
                       <button
                         onClick={() => handleManualSave(r)}
                         disabled={isSaving || (activeVariant ? savedIds.has(activeVariant.id) : savedIds.has(r.id))}
                         className="px-3 md:px-4 py-2 flex items-center justify-center gap-1.5 bg-emerald-500 text-white rounded-lg font-bold text-[11px] shadow-md active:scale-95 transition-all disabled:opacity-50"
                       >
                         {isSaving ? (
                           <div className="flex items-center gap-0.5">Saving<span className="tracking-[0.2em] animate-pulse">...</span></div>
                         ) : (
                           <><Save className="w-3.5 h-3.5" /> {(activeVariant ? savedIds.has(activeVariant.id) : savedIds.has(r.id)) ? "Saved" : "Save"}</>
                         )}
                       </button>
                       <button
                         onClick={() => { 
                           activeMainTab === "custom"
                          ? handleComposerGenerate()
                          : setRegenerateConfirm({ prompt: currentTabState.prompt, result: currentTabState.result, tab: activeMainTab })
                         }}
                         className="px-3 md:px-4 py-2 bg-primary text-primary-foreground rounded-lg font-bold text-[11px] flex items-center gap-1.5 shadow-md active:scale-95 transition-all"
                       >
                         <Zap className="w-3.5 h-3.5" /> Regen
                       </button>
                       <button 
                         onClick={handleExport} 
                         className="px-3 md:px-4 py-2 flex items-center justify-center gap-1.5 bg-muted text-foreground border border-border rounded-lg font-bold text-[11px] shadow-sm active:scale-95 transition-all"
                       >
                         <Download className="w-3.5 h-3.5" /> Export
                       </button>
                    </div>
                  </div>
                </div>
            </div>
            );
          })()}

          {currentTabState.mode === "complete" && currentTabState.result && (() => {
            const r = currentTabState.result;

            // --- Dynamic content from AI result ---
            const headline = r.copywriting?.headline?.primary || r.metaAd?.headline || r.creativeConcept?.title || 'Creative Generated';
            const bodyText = r.copywriting?.body?.primary
              || r.metaAd?.primaryText
              || r.copywriting?.body?.variations?.[0]
              || r.psychologyBlueprint?.emotionalJourney
              || r.creativeConcept?.rationale
              || `Creative generated from ${selectedIds.length} source creative${selectedIds.length !== 1 ? 's' : ''}.`;
            const ctaText   = r.copywriting?.cta?.primary || r.metaAd?.cta || '';
            const hookText  = r.copywriting?.hookText || r.psychologyBlueprint?.aidaFlow?.attention || '';
            const urgency   = r.copywriting?.urgencyText || '';
            const trust     = r.copywriting?.trustText || '';
            // Prefer the real vision scorer score from the active variant
            const variants2 = r.variants || [];
            const activeVariant2 = variants2[selectedVariantIdx] || variants2[0] || null;
            const variantScore2 = activeVariant2?.score?.overall || null;
            const score     = variantScore2 || r.creativeConcept?.targetScore || r.targetScore || '8.5';
            const tier      = r.creativeConcept?.performanceTier || r.performanceTier || 'PREMIUM';
            const improvementSummary = r.creativeConcept?.improvementSummary || r.creativeConcept?.rationale || '';
            const primaryTrigger    = r.psychologyBlueprint?.primaryTrigger || '';
            const scoreNum  = typeof score === 'number' ? score : (parseFloat(String(score)) || 8.5);
            const scoreColor = scoreNum >= 9 ? '#10b981' : scoreNum >= 8 ? '#007aff' : scoreNum >= 7 ? '#f59e0b' : '#ef4444';

            const handleCopyText = () => {
              const fullCopy = [headline, hookText, bodyText, ctaText, urgency].filter(Boolean).join('\n\n');
              navigator.clipboard.writeText(fullCopy);
              setCopiedText(true);
              setTimeout(() => setCopiedText(false), 3500);
            };

            return (
            <div className="shrink-0 p-2 md:p-3 grid grid-cols-1 md:grid-cols-[1fr_200px] gap-2 md:gap-3 bg-background border-t border-border">
               <div className="bg-muted/30 border border-border rounded-xl p-3 relative flex items-start min-h-[60px]">
                 <div className="flex-1 pr-10 space-y-1">
                   {hookText && (
                     <p className="text-[10px] md:text-xs font-bold text-primary/80 leading-tight">{hookText}</p>
                   )}
                   <p className="text-[11px] md:text-sm text-muted-foreground leading-snug line-clamp-2">
                      {bodyText}
                   </p>
                   {ctaText && (
                     <span className="inline-block text-[10px] font-bold text-primary uppercase tracking-wider border border-primary/30 rounded-full px-3 py-0.5">{ctaText}</span>
                   )}
                   {improvementSummary && (
                     <div className="mt-2 pt-2 border-t border-border">
                       <span className="text-[9px] font-bold text-emerald-400/70 uppercase tracking-wider">Improvements applied:</span>
                       <p className="text-[10px] text-emerald-400/60 leading-relaxed mt-0.5 line-clamp-2">
                         {Array.isArray(improvementSummary) ? improvementSummary.join(' • ') : improvementSummary}
                       </p>
                     </div>
                   )}
                 </div>
                 <button
                   onClick={handleCopyText}
                   className={cn(
                     "absolute top-3 right-3 p-2 transition-all border rounded-lg",
                     copiedText
                       ? "text-emerald-500 bg-emerald-500/10 border-emerald-500/30"
                       : "text-muted-foreground hover:text-primary bg-muted border-border"
                   )}
                   title={copiedText ? "Copied!" : "Copy creative text"}
                 >
                   {copiedText ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                 </button>
               </div>
               <div className="flex flex-col gap-2 md:gap-3">
                  <div className="flex-1 p-3 rounded-xl border flex flex-col justify-center" style={{ backgroundColor: `${scoreColor}10`, borderColor: `${scoreColor}20` }}>
                     <span className="text-[9px] font-semibold uppercase tracking-wider" style={{ color: `${scoreColor}99` }}>Score</span>
                     <div className="text-2xl font-bold font-mono" style={{ color: scoreColor }}>
                       {typeof score === 'number' ? score.toFixed(1) : String(score)}
                       <span className="text-xs opacity-30 ml-1">/10</span>
                     </div>
                     {activeVariant2?.score?.overall && (
                       <span className="text-[8px] opacity-50 mt-0.5">Vision scored</span>
                     )}
                  </div>
                  <div className="flex-1 p-4 rounded-xl bg-sky-500/5 border border-sky-500/10 flex flex-col justify-center">
                     <span className="text-[9px] font-semibold text-sky-400/60 uppercase tracking-wider">Tier</span>
                     <div className="text-lg font-bold text-sky-400 capitalize">
                       {tier}
                     </div>
                  </div>
               </div>
            </div>
            );
          })()}

          </>
          )}

        </section>

        {/* Global Image Popup Modal — shared across Top Ads, references, library. */}
        {previewImagePopup && (
          <EnlargedImageModal
            url={previewImagePopup.url}
            title={previewImagePopup.title || "Ad Preview"}
            onClose={() => setPreviewImagePopup(null)}
          />
        )}

        {/* Studio popup — generated-creative enlarge: no zoom, Prev/Next across
            every creative in the chat. Kept separate from the global popup. */}
        {studioImagePopup && (
          <StudioImageModal
            items={studioImagePopup.items}
            index={studioImagePopup.index}
            onIndexChange={(i) => setStudioImagePopup((p) => (p ? { ...p, index: i } : p))}
            onClose={() => setStudioImagePopup(null)}
          />
        )}

      </main>

        {/* Bottom composer — chat-conversation input for the Custom tab.
            Stays visible during generation (Generate is disabled while busy). */}
        {activeMainTab === "custom" && (
          <StudioComposer
            prompt={currentTabState.prompt}
            onPromptChange={(v) => updateTabState("custom", { prompt: v })}
            attachments={attachments}
            onOpenAttachments={() => setAttachOpen(true)}
            onRemoveAttachment={removeAttachment}
            contextAds={creatives
              .filter((c) => selectedIds.includes(c.adId))
              .map((c) => ({ id: c.adId, name: c.adName || "Top ad", thumbnailUrl: c.thumbnailUrl }))}
            onRemoveContextAd={(id) => setSelectedIds((prev) => prev.filter((x) => x !== id))}
            genTypes={genTypes}
            onToggleGenType={toggleGenType}
            style={stylePreset}
            onStyleChange={setStylePreset}
            directMode={directMode}
            onDirectModeChange={setDirectMode}
            premium3d={premium3d}
            onPremium3dChange={setPremium3d}
            onGenerate={handleComposerGenerate}
            isGenerating={currentTabState.isGenerating}
            generateLabel="Generate"
            placeholder={
              customMessages.length > 0
                ? "Reply with a new prompt to continue…"
                : "Describe the ad creative — offer, tone, colors…"
            }
          />
        )}
        </>
        )}

        {/* Attachment modal — opened from the composer "+" */}
        <AttachmentModal
          open={attachOpen}
          onOpenChange={setAttachOpen}
          attachments={attachments}
          onAddFiles={addFiles}
          onRemove={removeAttachment}
          onClear={clearAttachments}
        />

        {/* Top Ads picker — opened from the "Top ads" tab. Selected ads become
            context for the Custom chat; no navigation to a separate page. */}
        <TopAdsModal
          open={topAdsModalOpen}
          onOpenChange={setTopAdsModalOpen}
          creatives={creatives}
          initialSelected={selectedIds}
          onConfirm={(ids) => {
            setSelectedIds(ids)
            setActiveMainTab("custom")
            if (ids.length > 0) {
              toast.success(`${ids.length} top ad${ids.length === 1 ? "" : "s"} added as context`)
            }
          }}
          onEnlarge={(url, title) => setPreviewImagePopup({ url, title })}
        />

      <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
         .custom-scrollbar::-webkit-scrollbar-thumb {
           background: var(--border);
           border-radius: 10px;
         }
         .custom-scrollbar::-webkit-scrollbar-thumb:hover {
           background: var(--muted-foreground);
         }
      `}</style>

      {/* Regeneration Confirmation Sheet (Right Sidebar) */}
      <Sheet 
        open={!!regenerateConfirm} 
        onOpenChange={(open) => !open && setRegenerateConfirm(null)}
      >
        <SheetContent side="right" className="w-full sm:w-[400px] md:w-[500px] sm:max-w-[90vw] p-0 border-l border-white/[0.08] bg-background text-white overflow-hidden flex flex-col">
          <SheetHeader className="p-6 border-b border-white/[0.04] bg-card/50">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-500/20 flex items-center justify-center">
                <RefreshCcw className="w-5 h-5 text-sky-400" />
              </div>
              <div>
                <SheetTitle className="text-xl font-bold text-white tracking-tight">Refine Creative</SheetTitle>
                <SheetDescription className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                  Update requirements and generate a new version
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-6 py-8 space-y-10 custom-scrollbar">
            {/* Previous Requirements Display */}
            <div className="space-y-3">
              <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                <Database className="w-3 h-3" /> Previous Requirement
              </Label>
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] text-[13px] text-white/50 leading-relaxed font-normal italic">
                {regenerateConfirm?.prompt ? `"${regenerateConfirm.prompt}"` : "No previous prompt detected."}
              </div>
            </div>

            {/* New Requirement Input */}
            <div className="space-y-4">
              <Label className="text-[10px] font-bold text-sky-400 uppercase tracking-widest flex items-center gap-2">
                <Sparkles className="w-3 h-3" /> New Requirement
              </Label>
              <Textarea 
                value={regenerateConfirm?.newRequirement || ""}
                onChange={(e) => setRegenerateConfirm(prev => prev ? { ...prev, newRequirement: e.target.value } : null)}
                placeholder="What should be changed or improved?"
                className="min-h-[180px] bg-white/[0.03] border-white/[0.08] focus:border-sky-500/50 rounded-xl p-4 text-[14px] leading-relaxed resize-none text-white placeholder:text-muted-foreground outline-none ring-0 focus-visible:ring-0 transition-all shadow-inner"
              />
            </div>
          </div>

          <SheetFooter className="p-6 border-t border-white/[0.04] bg-card/50">
            <Button 
              onClick={() => {
                if (regenerateConfirm) {
                  const combinedPrompt = regenerateConfirm.newRequirement 
                    ? `${regenerateConfirm.prompt}\n\nAdditional Requirement: ${regenerateConfirm.newRequirement}`
                    : regenerateConfirm.prompt;
                  
                  updateTabState(regenerateConfirm.tab, { prompt: combinedPrompt })
                  // Do NOT pass the old image as reference — it forces the image generator to
                  // create a "VERSION 2" of the old creative, ignoring the new requirements.
                  // Generate completely fresh based on the new prompt.
                  const overrideOpts = regenerateConfirm.result?.sourceAdIds ? { adIds: regenerateConfirm.result.sourceAdIds } : undefined;
                  handleGenerate(overrideOpts, combinedPrompt)
                  setRegenerateConfirm(null)
                }
              }}
              disabled={currentTabState.isGenerating || !regenerateConfirm?.newRequirement?.trim()}
              className="w-full h-14 bg-sky-600 hover:bg-sky-500 text-white rounded-md font-black text-xs uppercase tracking-widest transition-all shadow-sm shadow-sky-500/20 active:scale-95 border-t border-white/20 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Generate
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  )
}
