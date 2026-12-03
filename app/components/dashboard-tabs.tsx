"use client";

import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import { useMutation, useQuery, useConvex } from "convex/react";
import { api } from "@/convex/_generated/api";
import { getConvexErrorMessage } from "@/lib/convex-errors";
import { Id } from "@/convex/_generated/dataModel";
import { forceSaveDraft } from "@/lib/onlyoffice-draft";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SelectDemo } from "@/app/components/select";
import { toast } from "sonner";
import dynamic from "next/dynamic";
import { DeleteDeliverable } from "@/app/components/deleteDeliverable";
import AdminImradOnlyOffice from "@/app/components/admin-imrad-onlyoffice";
import { ImradProgressSummary } from "@/app/components/imrad-progress-summary";
import { CHAPTER_PHASES, chapterOf, computeProgress } from "@/lib/progress";
import {
  MoreVertical,
  FileText,
  FileSpreadsheet,
  Presentation,
  FileArchive,
  File as FileIcon,
  UploadCloud,
  CheckSquare,
  CalendarDays,
  Loader2,
  Play,
  Check,
  Undo2,
  RotateCcw,
  CheckCircle2,
  Clock,
  Info,
  Pencil,
  Eye,
  Plus,
  X,
   Lock,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const PDFViewer = dynamic(
  () => import("@/app/components/PDFViewer").then((mod) => ({ default: mod.PDFViewer })),
  {
    ssr: false,
    loading: () => <div className="flex items-center justify-center h-64">Loading PDF viewer...</div>,
  }
);

const OnlyOfficeEditor = dynamic(() => import("@/app/components/editor/document-editor"), {
  ssr: false,
});

const isPdf = (fileName: string) => fileName.toLowerCase().endsWith(".pdf");
// Office files open in OnlyOffice; PDFs stay in your own PDFViewer (it supports highlightPage)
const OFFICE_EXTENSIONS = ["doc", "docx", "odt", "xls", "xlsx", "ods", "ppt", "pptx", "odp"];
const isOffice = (fileName: string) =>
  OFFICE_EXTENSIONS.includes(fileName.split(".").pop()?.toLowerCase() ?? "");
const isWordDocument = (fileName: string) =>
  ["doc", "docx", "odt"].includes(fileName.split(".").pop()?.toLowerCase() ?? "");

// Icon + color per file type
const fileStyle = (fileName: string) => {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf")
    return { icon: FileText, wrap: "bg-red-100 text-red-600 dark:bg-red-900/50 dark:text-red-300" };
  if (["doc", "docx", "odt"].includes(ext))
    return { icon: FileText, wrap: "bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300" };
  if (["xls", "xlsx", "ods"].includes(ext))
    return { icon: FileSpreadsheet, wrap: "bg-green-100 text-green-600 dark:bg-green-900/50 dark:text-green-300" };
  if (["ppt", "pptx", "odp"].includes(ext))
    return { icon: Presentation, wrap: "bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-300" };
  if (ext === "zip")
    return { icon: FileArchive, wrap: "bg-violet-100 text-violet-600 dark:bg-violet-900/50 dark:text-violet-300" };
  return { icon: FileIcon, wrap: "bg-muted text-muted-foreground" };
};

const IMRAD_ABSTRACT_MAX_WORDS = 250;

function countImradAbstractWords(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function getImradStatusLabel(
  status: string,
  revisionTarget: string | null,
  hasVerificationComment: boolean
) {
  if (
    status === "student_editing" &&
    hasVerificationComment &&
    revisionTarget === "instructor"
  ) {
    return "Changes requested by instructor";
  }
  if (
    status === "student_editing" &&
    hasVerificationComment &&
    revisionTarget === "admin"
  ) {
    return "Changes requested by admin";
  }
  if (status === "student_editing") return "In progress";
  if (status === "instructor_review" || status === "verification") {
    return "Under instructor review";
  }
  if (status === "admin_review" || status === "approved") {
    return "Under admin review";
  }
  if (status === "completed" || status === "archived") return "Completed";
  if (status === "rejected") return "Rejected";
  return "Processing";
}

const BADGE_BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap";
// Version pill: slightly stronger contrast than before (bg-blue-100 instead of bg-blue-50)
const VERSION_PILL =
  "inline-flex rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-900/40 dark:text-blue-300";
// min-w-0 lets cards shrink inside flex/grid parents so wide tables scroll inside the card
const CARD = "min-w-0 max-w-full rounded-2xl border bg-card shadow-xs";
const TH = "px-4 py-3 text-left text-sm font-semibold text-foreground whitespace-nowrap";
const EDITOR_SESSION_KEY = "student-editor-session";

// Each row gets its own URL, so "Download File" always points to the right file.
function DownloadItem({ storageId }: { storageId?: string }) {
  const url = useQuery(
    api.dashboard.getFileUrl,
    storageId ? { storageId: storageId as Id<"_storage"> } : "skip"
  );
  return (
    <DropdownMenuItem asChild disabled={!url}>
      <a href={url ?? "#"} target="_blank" rel="noopener noreferrer">
        Download File
      </a>
    </DropdownMenuItem>
  );
}

// Student-side task button. "Mark as Done" sends the task to the instructor for review.
function TaskActions({
  status,
  onChange,
}: {
  status: string;
  onChange: (s: "in_progress" | "under_review") => void;
}) {
  if (status === "completed")
    return (
      <Button size="sm" disabled variant="outline" className="rounded-lg gap-1.5 text-muted-foreground">
        <Check className="h-3.5 w-3.5" /> Completed
      </Button>
    );

  if (status === "under_review")
    return (
      <Button
        size="sm"
        variant="outline"
        className="rounded-lg gap-1.5 text-blue-700 border-blue-300 dark:text-blue-300 dark:border-blue-800"
        onClick={() => onChange("in_progress")}
      >
        <Undo2 className="h-3.5 w-3.5" /> Undo
      </Button>
    );

  if (status === "needs_revision")
    return (
      <Button
        size="sm"
        className="rounded-lg gap-1.5 bg-orange-500 text-white hover:bg-orange-600"
        onClick={() => onChange("under_review")}
      >
        <RotateCcw className="h-3.5 w-3.5" /> Resubmit
      </Button>
    );

  if (status === "in_progress")
    return (
      <Button
        size="sm"
        className="rounded-lg gap-1.5 bg-blue-600 text-white hover:bg-blue-700"
        onClick={() => onChange("under_review")}
      >
        Mark as Done
      </Button>
    );

  return (
    <Button
      size="sm"
      className="rounded-lg gap-1.5 bg-blue-600 text-white hover:bg-blue-700"
      onClick={() => onChange("in_progress")}
    >
      <Play className="h-3.5 w-3.5" /> Start Task
    </Button>
  );
}

export function TabsDemo({
  capstoneProjectId,
  proposalResult,
  isArchived = false,
  highlightDeliverableId,
  highlightPage,
  showBanner = true,
}: {
  capstoneProjectId?: Id<"capstoneProjects">;
  proposalResult?: "passed" | "passed_with_revisions" | "failed";
  isArchived?: boolean;
  highlightDeliverableId?: Id<"deliverables"> | null;
  highlightPage?: number | null;
  /** Set to false if your page already renders its own "Manuscript & Task Management" banner. */
  showBanner?: boolean;
}) {
  const router = useRouter();
  const { user } = useUser();
  const convex = useConvex();
  // Assumes Clerk publicMetadata.role === "admin". Change this line if your admin check differs.
  const isAdmin = (user?.publicMetadata as { role?: string } | undefined)?.role === "admin";

  // Upload section
  const [showUpload, setShowUpload] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tasks filter
  const [taskFilter, setTaskFilter] = useState("all");

  // PDF viewer
  const [selectedDeliverable, setSelectedDeliverable] = useState<{
    fileName: string;
    storageId: string;
    deliverableId: string;
    initialPage: number;
  } | null>(null);
  const fileUrl = useQuery(
    api.dashboard.getFileUrl,
    selectedDeliverable ? { storageId: selectedDeliverable.storageId as Id<"_storage"> } : "skip"
  );

  // OnlyOffice editor (Word / Excel / PowerPoint)
  const [officeDoc, setOfficeDoc] = useState<{
    fileName: string;
    storageId: string;
    deliverableId: string;
    phase: string;
    mode: "edit" | "view";
    fileUrl?: string;
    draft?: {
      id: Id<"deliverableDrafts">;
      baseVersion: number;
      sessionRevision: number;
      docKey: string;
      phase: string;
      fileSize: string;
    };
  } | null>(null);
  const [activeImradEditor, setActiveImradEditor] = useState<{
    submissionId: Id<"imradSubmissions">;
    storageId: Id<"_storage">;
    fileName: string;
    fileUrl: string;
    status: string;
    completedParts: number[];
  } | null>(null);
  const [showImradSubmitDialog, setShowImradSubmitDialog] = useState(false);
  const [imradAbstract, setImradAbstract] = useState("");
  const [imradKeywordsText, setImradKeywordsText] = useState("");
  const [imradSubmitError, setImradSubmitError] = useState("");
  const [submittingImrad, setSubmittingImrad] = useState(false);
  const [startingImrad, setStartingImrad] = useState(false);
  const [isRestoringEditor, setIsRestoringEditor] = useState(false);
  const restoreAttemptStartedRef = useRef(false);
  const imradAbstractWordCount = countImradAbstractWords(imradAbstract);

  useLayoutEffect(() => {
    if (sessionStorage.getItem(EDITOR_SESSION_KEY)) {
      setIsRestoringEditor(true);
    }
  }, []);

  const officeUrl = useQuery(
    api.dashboard.getFileUrl,
    officeDoc ? { storageId: officeDoc.storageId as Id<"_storage"> } : "skip"
  );

  // Remember the file URL once it has loaded, so a late save that replaces the
  // draft file can't tear the editor down while you're working in it.
  const [loadedOfficeUrl, setLoadedOfficeUrl] = useState<{ storageId: string; url: string } | null>(null);

  useEffect(() => {
    if (!officeDoc) {
      setLoadedOfficeUrl(null);
      return;
    }
    if (
      typeof officeUrl === "string" &&
      officeUrl.startsWith("http") &&
      loadedOfficeUrl?.storageId !== officeDoc.storageId
    ) {
      setLoadedOfficeUrl({ storageId: officeDoc.storageId, url: officeUrl });
    }
  }, [officeDoc, officeUrl, loadedOfficeUrl]);

  const resolvedOfficeUrl =
    officeDoc?.fileUrl ??
    (officeDoc && loadedOfficeUrl?.storageId === officeDoc.storageId
      ? loadedOfficeUrl.url
      : null);

  // Only complain if the file never loaded at all
  useEffect(() => {
    if (officeDoc && officeUrl === null && !resolvedOfficeUrl) {
      toast.error("The draft file is missing. Please try again.");
      if (isRestoringEditor) {
        sessionStorage.removeItem(EDITOR_SESSION_KEY);
        setIsRestoringEditor(false);
      }
      setOfficeDoc(null);
    }
  }, [officeDoc, officeUrl, resolvedOfficeUrl, isRestoringEditor]);

  const generateUploadUrl = useMutation(api.dashboard.generateUploadUrl);
  const saveDeliverable = useMutation(api.dashboard.saveDeliverable);
  const studentUpdateTask = useMutation(api.dashboard.studentUpdateTask);
  const startDraft = useMutation(api.drafts.startDraft);

  const deliverables = useQuery(
    api.dashboard.getDeliverables,
    capstoneProjectId ? { capstoneProjectId } : "skip"
  );
  const tasks = useQuery(
    api.dashboard.getTasks,
    capstoneProjectId ? { capstoneProjectId } : "skip"
  );
  const imradProgress = useQuery(
    api.imrad.projectProgress,
    capstoneProjectId ? { projectId: capstoneProjectId } : "skip"
  );
  const generateStudentGuideUploadUrl = useMutation(
    api.imrad.generateStudentGuideUploadUrl
  );
  const startStudentImrad = useMutation(api.imrad.startStudentImrad);
  const submitStudentImrad = useMutation(api.imrad.submitStudentImrad);

  type Deliverable = NonNullable<typeof deliverables>[number];

  // Restore editor session if the page was refreshed during an edit
  useEffect(() => {
    if (!deliverables || officeDoc || restoreAttemptStartedRef.current) return;
    const saved = sessionStorage.getItem(EDITOR_SESSION_KEY);
    if (!saved) return;

    restoreAttemptStartedRef.current = true;
    let target: { deliverableId: string } | null = null;
    try {
      target = JSON.parse(saved) as { deliverableId: string };
    } catch {
      sessionStorage.removeItem(EDITOR_SESSION_KEY);
      setIsRestoringEditor(false);
      return;
    }

    const deliverable = deliverables.find((item) => item._id === target?.deliverableId);
    if (!deliverable) {
      sessionStorage.removeItem(EDITOR_SESSION_KEY);
      setIsRestoringEditor(false);
      return;
    }

    setIsRestoringEditor(true);
    void startDraft({ deliverableId: deliverable._id })
      .then((draft) => {
        setOfficeDoc({
          fileName: deliverable.fileName,
          storageId: draft.storageId,
          deliverableId: deliverable._id,
          phase: deliverable.phase,
          mode: "edit",
          draft: {
            id: draft.draftId,
            baseVersion: draft.baseVersion,
            sessionRevision: draft.sessionRevision,
            docKey: `draft-${draft.draftId}-${draft.sessionRevision}`,
            phase: deliverable.phase,
            fileSize: deliverable.fileSize,
          },
        });
      })
      .catch((error) => {
        sessionStorage.removeItem(EDITOR_SESSION_KEY);
        setIsRestoringEditor(false);
        toast.error(getConvexErrorMessage(error, "Couldn't restore the editor."));
      });
  }, [deliverables, officeDoc, startDraft]);

  const progress = useMemo(() => computeProgress(deliverables ?? []), [deliverables]);
  const manuscriptChapterRows = progress.chapters.map((chapter, index) => ({
    phase: CHAPTER_PHASES[index],
    uploadPhase: `Chapter ${chapter.chapter}`,
    deliverable: deliverables?.find((item) => item._id === chapter.latestId) ?? null,
  }));
  const imradSubmission = imradProgress?.submission ?? null;
  const showImradRow = !!imradProgress?.unlockedAt || !!imradSubmission;
  const canStartImrad =
    !imradSubmission || imradSubmission.status === "rejected";
  const canSubmitImrad =
    imradSubmission?.status === "student_editing" &&
    imradSubmission.completedParts.length === 4 &&
    imradSubmission.savedAt !== null &&
    imradSubmission.revision >= imradSubmission.requiredSaveRevision;
  const imradSubmitTarget =
    imradSubmission?.revisionTarget === "admin" ? "admin" : "instructor";
  const chosenChapter = chapterOf(phase);
  const chosen = chosenChapter ? progress.chapters[chosenChapter - 1] : null;
  const alreadyApproved = chosen?.status === "approved";

  // Chapters 4-5 stay locked until the proposal defense is passed
  const proposalDone =
    proposalResult === "passed" || proposalResult === "passed_with_revisions";
  const proposalLocked = !!chosenChapter && chosenChapter >= 4 && !proposalDone;

  let uploadHint = "";
  if (chosenChapter && chosen) {
    if (proposalLocked)
      uploadHint =
        proposalResult === "failed"
          ? `Your proposal defense was not passed. Chapter ${chosenChapter} stays locked until a re-defense is passed.`
          : `Chapter ${chosenChapter} unlocks after you pass the proposal defense.`;
    else if (alreadyApproved) uploadHint = `Chapter ${chosenChapter} is already approved.`;
    else if (chosen.status === "needs_revision")
      uploadHint = `Resubmitting sends Chapter ${chosenChapter} back to your adviser for review.`;
    else if (chosen.status === "under_review")
      uploadHint = `This replaces the version under review.`;
    else uploadHint = `Uploading sends Chapter ${chosenChapter} to your adviser for review.`;
  }

  // Deep-link from a notification: open the PDF at the right page
  useEffect(() => {
    if (!highlightDeliverableId || !deliverables) return;
    const match = deliverables.find((d) => d._id === highlightDeliverableId);
    if (match && match.storageId && isPdf(match.fileName)) {
      setSelectedDeliverable({
        fileName: match.fileName,
        storageId: match.storageId,
        deliverableId: match._id,
        initialPage: highlightPage || 1,
      });
      setTimeout(() => {
        router.replace(window.location.pathname, { scroll: false });
      }, 500);
    }
  }, [highlightDeliverableId, highlightPage, deliverables, router]);

  const changeTaskStatus = async (taskId: Id<"tasks">, status: "in_progress" | "under_review") => {
    try {
      await studentUpdateTask({ taskId, status });
      if (status === "under_review") toast.success("Sent to your instructor for review.");
    } catch (err) {
      console.error(err);
      toast.error(getConvexErrorMessage(err, "Couldn't update the task. Try again."));
    }
  };

  const startImradProcess = async () => {
    if (!capstoneProjectId || !imradProgress?.unlockedAt || startingImrad) return;
    setStartingImrad(true);
    try {
      const templateResponse = await fetch("/imrad/imrad-conversion-guide.pdf");
      if (!templateResponse.ok) {
        throw new Error("Could not load the IMRaD sample guide.");
      }
      const templateFile = await templateResponse.blob();
      if (templateFile.type !== "application/pdf") {
        throw new Error("The IMRaD sample guide is not a PDF.");
      }

      const uploadUrl = await generateStudentGuideUploadUrl({
        projectId: capstoneProjectId,
      });
      const uploadResponse = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: templateFile,
      });
      if (!uploadResponse.ok) {
        throw new Error("Could not copy the IMRaD guide to team storage.");
      }
      const uploadResult: unknown = await uploadResponse.json();
      if (
        !uploadResult ||
        typeof uploadResult !== "object" ||
        !("storageId" in uploadResult) ||
        typeof uploadResult.storageId !== "string"
      ) {
        throw new Error("The guide upload returned an invalid storage ID.");
      }

      const document = await startStudentImrad({
        projectId: capstoneProjectId,
        storageId: uploadResult.storageId as Id<"_storage">,
      });
      if (!document.url) {
        throw new Error("The team IMRaD file was created, but its URL is unavailable.");
      }
      setActiveImradEditor({
        submissionId: document.submissionId,
        storageId: document.storageId,
        fileName: document.fileName,
        fileUrl: document.url,
        status: document.status,
        completedParts: document.completedParts,
      });
    } catch (error) {
      console.error("Failed to start student IMRaD:", error);
      toast.error(
        getConvexErrorMessage(error, "Could not start the IMRaD process.")
      );
    } finally {
      setStartingImrad(false);
    }
  };

  const openImradDocument = () => {
    const submission = imradProgress?.submission;
    if (!submission?.storageId || !submission.fileName || !submission.fileUrl) {
      toast.error("The team IMRaD file is unavailable.");
      return;
    }
    setActiveImradEditor({
      submissionId: submission.submissionId,
      storageId: submission.storageId,
      fileName: submission.fileName,
      fileUrl: submission.fileUrl,
      status: submission.status,
      completedParts: submission.completedParts,
    });
  };

  const openImradSubmitDialog = () => {
    if (!imradSubmission) return;
    setImradAbstract(imradSubmission.abstract ?? "");
    setImradKeywordsText(imradSubmission.keywords.join(", "));
    setImradSubmitError("");
    setShowImradSubmitDialog(true);
  };

  const submitImradForInstructor = async () => {
    if (!imradSubmission || submittingImrad) return;
    const abstract = imradAbstract.trim();
    const keywords = imradKeywordsText
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean);
    if (!abstract) {
      setImradSubmitError("Enter the IMRaD abstract.");
      return;
    }
    if (countImradAbstractWords(abstract) > IMRAD_ABSTRACT_MAX_WORDS) {
      setImradSubmitError(
        `The abstract cannot exceed ${IMRAD_ABSTRACT_MAX_WORDS} words.`
      );
      return;
    }
    if (keywords.length < 3) {
      setImradSubmitError("Enter at least 3 keywords, separated by commas.");
      return;
    }

    setSubmittingImrad(true);
    setImradSubmitError("");
    try {
      await submitStudentImrad({
        submissionId: imradSubmission.submissionId,
        abstract,
        keywords,
      });
      setShowImradSubmitDialog(false);
      toast.success(`Your IMRaD was submitted to your ${imradSubmitTarget}.`);
    } catch (submitError) {
      setImradSubmitError(
        getConvexErrorMessage(
          submitError,
          "Could not submit the IMRaD to your instructor."
        )
      );
    } finally {
      setSubmittingImrad(false);
    }
  };

  // Open (or create) the draft and open the editor on it.
  const startEdit = async (d: Deliverable) => {
    try {
      const draft = await startDraft({ deliverableId: d._id });
      setOfficeDoc({
        fileName: d.fileName,
        storageId: draft.storageId,
        deliverableId: d._id,
        phase: d.phase,
        mode: "edit",
        draft: {
          id: draft.draftId,
          baseVersion: draft.baseVersion,
          sessionRevision: draft.sessionRevision,
          docKey: `draft-${draft.draftId}-${draft.sessionRevision}`,
          phase: d.phase,
          fileSize: d.fileSize,
        },
      });
      sessionStorage.setItem(
        EDITOR_SESSION_KEY,
        JSON.stringify({ deliverableId: d._id }),
      );
    } catch (err) {
      toast.error(getConvexErrorMessage(err, "Couldn't open the editor."));
    }
  };

  const selectChapter = async (targetPhase: string, hasChanges: boolean) => {
    const target = deliverables
      ?.filter((item) => item.phase === targetPhase)
      .reduce<Deliverable | null>(
        (latest, item) => (!latest || item.version > latest.version ? item : latest),
        null,
      );

    if (!target?.storageId) throw new Error("This chapter has no available file.");
    if (!isOffice(target.fileName) && !isPdf(target.fileName)) {
      throw new Error("This file type cannot be opened in OnlyOffice.");
    }

    const current = officeDoc;
    if (current?.draft && hasChanges) {
      await forceSaveDraft(
        current.draft.docKey,
        () =>
          convex.query(api.drafts.getByDeliverable, {
            deliverableId: current.deliverableId as Id<"deliverables">,
          }),
        current.storageId,
      );
    }

    if (isPdf(target.fileName)) {
      const targetUrl = await convex.query(api.dashboard.getFileUrl, {
        storageId: target.storageId as Id<"_storage">,
      });
      if (!targetUrl) throw new Error("The selected chapter file is unavailable.");
      sessionStorage.removeItem(EDITOR_SESSION_KEY);
      setOfficeDoc({
        fileName: target.fileName,
        storageId: target.storageId,
        deliverableId: target._id,
        phase: target.phase,
        mode: "view",
        fileUrl: targetUrl,
      });
      return;
    }

    const draft = await startDraft({ deliverableId: target._id });
    const targetUrl = await convex.query(api.dashboard.getFileUrl, {
      storageId: draft.storageId,
    });
    if (!targetUrl) throw new Error("The selected chapter draft is unavailable.");
    setOfficeDoc({
      fileName: target.fileName,
      storageId: draft.storageId,
      deliverableId: target._id,
      phase: target.phase,
      mode: "edit",
      fileUrl: targetUrl,
      draft: {
        id: draft.draftId,
        baseVersion: draft.baseVersion,
        sessionRevision: draft.sessionRevision,
        docKey: `draft-${draft.draftId}-${draft.sessionRevision}`,
        phase: target.phase,
        fileSize: target.fileSize,
      },
    });
    sessionStorage.setItem(
      EDITOR_SESSION_KEY,
      JSON.stringify({ deliverableId: target._id }),
    );
  };

  const getDraftStorageIdForCompare = async () => {
    if (!officeDoc?.draft) return null;
    const draft = await convex.query(api.drafts.getByDeliverable, {
      deliverableId: officeDoc.deliverableId as Id<"deliverables">,
    });
    return draft?.storageId ?? null;
  };

  const compareVersion = async (
    targetDeliverableId: string,
    shouldForceSave: boolean,
    draftStorageIdAtSelection: string | null,
  ) => {
    const current = officeDoc;
    if (!current || !deliverables) throw new Error("The current manuscript is unavailable.");
    const selected = deliverables.find((item) => item._id === targetDeliverableId);
    if (!selected?.storageId || selected.phase !== current.phase) {
      throw new Error("The selected version is unavailable for comparison.");
    }

    let comparisonStorageId = selected.storageId;
    let comparisonFileName = selected.fileName;
    let comparisonVersion = selected.version;
    let comparisonIsDraft = false;
    let savedDraft: {
      _id: Id<"deliverableDrafts">;
      storageId: Id<"_storage">;
      baseVersion: number;
    } | null = null;
    const baseDeliverable = deliverables.find((item) => item._id === current.deliverableId);

    if (current.draft) {
      const getDraft = () =>
        convex.query(api.drafts.getByDeliverable, {
          deliverableId: current.deliverableId as Id<"deliverables">,
        });
      const beforeSave = await getDraft();
      if (!beforeSave) throw new Error("The current draft could not be loaded.");
      if (shouldForceSave) {
        if (!draftStorageIdAtSelection) {
          throw new Error("Couldn't verify the draft version selected for saving.");
        }
        if (beforeSave.storageId === draftStorageIdAtSelection) {
          await forceSaveDraft(
            current.draft.docKey,
            getDraft,
            draftStorageIdAtSelection,
          );
        }
      }
      savedDraft = await getDraft();
      if (!savedDraft) throw new Error("The current draft could not be loaded.");

      const draftHasChanges = savedDraft.storageId !== baseDeliverable?.storageId;
      if (draftHasChanges) {
        comparisonStorageId = savedDraft.storageId;
        comparisonFileName = current.fileName;
        comparisonVersion = savedDraft.baseVersion;
        comparisonIsDraft = true;
      } else {
        const latestSaved = deliverables
          .filter((item) => item.phase === current.phase)
          .reduce<Deliverable | null>(
            (latest, item) => (!latest || item.version > latest.version ? item : latest),
            null,
          );
        if (!latestSaved?.storageId) {
          throw new Error("The latest submitted version is unavailable.");
        }
        comparisonStorageId = latestSaved.storageId;
        comparisonFileName = latestSaved.fileName;
        comparisonVersion = latestSaved.version;
      }
    } else {
      const latestSaved = deliverables
        .filter((item) => item.phase === current.phase)
        .reduce<Deliverable | null>(
          (latest, item) => (!latest || item.version > latest.version ? item : latest),
          null,
        );
      if (!latestSaved?.storageId) {
        throw new Error("The latest submitted version is unavailable.");
      }
      comparisonStorageId = latestSaved.storageId;
      comparisonFileName = latestSaved.fileName;
      comparisonVersion = latestSaved.version;
    }

    if (!isWordDocument(selected.fileName) || !isWordDocument(comparisonFileName)) {
      throw new Error("ONLYOFFICE comparison is available for Word documents only.");
    }

    const [selectedFileUrl, comparisonFileUrl] = await Promise.all([
      convex.query(api.dashboard.getFileUrl, {
        storageId: selected.storageId as Id<"_storage">,
      }),
      convex.query(api.dashboard.getFileUrl, {
        storageId: comparisonStorageId as Id<"_storage">,
      }),
    ]);
    if (!selectedFileUrl || !comparisonFileUrl) {
      throw new Error("One of the selected manuscript files is unavailable.");
    }

    if (savedDraft && comparisonIsDraft && current.draft) {
      const currentDraft = savedDraft;
      setOfficeDoc((active) => {
        if (!active?.draft || active.draft.id !== current.draft?.id) return active;
        return {
          ...active,
          storageId: currentDraft.storageId,
          fileUrl: comparisonFileUrl,
          draft: {
            ...active.draft,
            docKey: active.draft.docKey,
          },
        };
      });
    }

    return {
      selectedDeliverableId: selected._id,
      selectedVersion: selected.version,
      selectedFileName: selected.fileName,
      selectedFileUrl,
      comparisonFileUrl,
      comparisonStorageId,
      comparisonFileType: comparisonFileName.split(".").pop()?.toLowerCase() ?? "docx",
      comparisonVersion,
      comparisonIsDraft,
    };
  };

  const viewDocument = (d: Deliverable) => {
    if (isPdf(d.fileName)) {
      setSelectedDeliverable({
        fileName: d.fileName,
        storageId: d.storageId!,
        deliverableId: d._id,
        initialPage: 1,
      });
    } else if (isOffice(d.fileName)) {
      setOfficeDoc({
        fileName: d.fileName,
        storageId: d.storageId!,
        deliverableId: d._id,
        phase: d.phase,
        mode: "view",
      });
    }
  };

  // Close saves edits to the draft; only Submit persists a new version.
  const closeEditor = async (hasChanges: boolean) => {
    const doc = officeDoc;
    if (doc?.draft && hasChanges) {
      const deliverableId = doc.deliverableId as Id<"deliverables">;
      await forceSaveDraft(
        doc.draft.docKey,
        () => convex.query(api.drafts.getByDeliverable, { deliverableId }),
        doc.storageId,
      );
    }
    setOfficeDoc(null);
    sessionStorage.removeItem(EDITOR_SESSION_KEY);
  };

  // Submit button in the editor header: save latest edits, then create the next version.
  const submitDraft = async (hasChanges: boolean) => {
    const doc = officeDoc;
    if (!doc?.draft || !capstoneProjectId) throw new Error("Missing project.");
    const deliverableId = doc.deliverableId as Id<"deliverables">;
    const getDraft = () =>
      convex.query(api.drafts.getByDeliverable, { deliverableId });
    const latest = hasChanges
      ? await forceSaveDraft(doc.draft.docKey, getDraft, doc.storageId)
      : await getDraft();
    if (!latest) throw new Error("Draft not found.");
    const version = await saveDeliverable({
      storageId: latest.storageId,
      fileName: doc.fileName,
      phase: doc.draft.phase,
      fileSize: doc.draft.fileSize,
      capstoneProjectId,
      draftId: latest._id,
    });
    const savedVersion = (await convex.query(api.dashboard.getDeliverables, {
      capstoneProjectId,
    })).find(
      (deliverable) =>
        deliverable.phase === doc.draft?.phase && deliverable.version === version,
    );
    if (!savedVersion?.storageId) {
      throw new Error(
        `Submitted version ${version}, but couldn't reopen the editor from that version.`,
      );
    }

    const nextDraft = await startDraft({ deliverableId: savedVersion._id });
    const nextDraftUrl = await convex.query(api.dashboard.getFileUrl, {
      storageId: nextDraft.storageId,
    });
    if (!nextDraftUrl) {
      throw new Error(
        `Submitted version ${version}, but couldn't load a new draft from it.`,
      );
    }

    setOfficeDoc({
      fileName: savedVersion.fileName,
      storageId: nextDraft.storageId,
      deliverableId: savedVersion._id,
      phase: savedVersion.phase,
      mode: "edit",
      fileUrl: nextDraftUrl,
      draft: {
        id: nextDraft.draftId,
        baseVersion: nextDraft.baseVersion,
        sessionRevision: nextDraft.sessionRevision,
        docKey: `draft-${nextDraft.draftId}-${nextDraft.sessionRevision}`,
        phase: savedVersion.phase,
        fileSize: savedVersion.fileSize,
      },
    });
    sessionStorage.setItem(
      EDITOR_SESSION_KEY,
      JSON.stringify({ deliverableId: savedVersion._id }),
    );
    toast.success(`Submitted as version ${version}. You can continue editing.`);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) setFile(e.target.files[0]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.[0]) setFile(e.dataTransfer.files[0]);
  };

  const closeUpload = () => {
    setShowUpload(false);
    setFile(null);
    setPhase("");
  };

  const handleUpload = async () => {
    if (!file || !phase || !capstoneProjectId) {
      toast.error("Please select a file and chapter first.");
      return;
    }
    if (alreadyApproved) {
      toast.error("This chapter is already approved.");
      return;
    }
    if (proposalLocked) {
      toast.error("Pass the proposal defense before uploading Chapter 4 or 5.");
      return;
    }
    setUploading(true);
    try {
      const uploadUrl = await generateUploadUrl();

      const formData = new FormData();
      formData.append("file", file);

      const result = await fetch(uploadUrl, {
        method: "POST",
        body: formData,
      });

      if (!result.ok) {
        throw new Error(`Upload failed with status ${result.status}`);
      }

      const { storageId } = await result.json();

      await saveDeliverable({
        storageId,
        fileName: file.name,
        phase,
        fileSize: `${(file.size / (1024 * 1024)).toFixed(2)}MB`,
        capstoneProjectId,
      });

      toast.success("Uploaded successfully!");
      closeUpload();
    } catch (err) {
      console.error(err);
      toast.error(`Upload failed: ${getConvexErrorMessage(err, "Please try again.")}`);
    } finally {
      setUploading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    if (status === "approved") return "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300";
    if (status === "under_review") return "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300";
    return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300";
  };

  const getStatusLabel = (status: string) => {
    if (status === "approved") return "Approved";
    if (status === "under_review") return "Under Review";
    return "Needs Revision";
  };

  const getStatusIcon = (status: string) => {
    if (status === "approved") return CheckCircle2;
    if (status === "under_review") return Clock;
    return RotateCcw;
  };

  const getTaskBadge = (status: string) => {
    if (status === "completed") return "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300";
    if (status === "in_progress") return "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300";
    if (status === "under_review") return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300";
    if (status === "needs_revision") return "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300";
    return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  };

  const getTaskDot = (status: string) => {
    if (status === "completed") return "bg-green-600";
    if (status === "in_progress") return "bg-blue-600";
    if (status === "under_review") return "bg-amber-500";
    if (status === "needs_revision") return "bg-orange-500";
    return "bg-slate-400";
  };

  const getTaskLabel = (status: string) => {
    if (status === "completed") return "Completed";
    if (status === "in_progress") return "In Progress";
    if (status === "under_review") return "Waiting to be checked by instructor";
    if (status === "needs_revision") return "Needs Revision";
    return "Pending";
  };

  // Priority is optional: the column only shows if your tasks have a `priority` field.
  const getPriority = (task: unknown) =>
    (task as { priority?: string }).priority?.toLowerCase();
  const hasPriority = !!tasks?.some((t) => getPriority(t));
  const priorityBadge = (p?: string) => {
    if (p === "high") return "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300";
    if (p === "medium") return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300";
    return "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300";
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const formatDateTime = (dateStr: string) => {
    const d = new Date(dateStr);
    const time = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    return `${formatDate(dateStr)} at ${time}`;
  };

  const filteredTasks = (tasks ?? []).filter((t) => {
    if (taskFilter === "all") return true;
    return t.status === taskFilter;
  });

  const taskCounts = {
    all: tasks?.length ?? 0,
    pending: tasks?.filter((t) => t.status === "pending").length ?? 0,
    in_progress: tasks?.filter((t) => t.status === "in_progress").length ?? 0,
    under_review: tasks?.filter((t) => t.status === "under_review").length ?? 0,
    needs_revision: tasks?.filter((t) => t.status === "needs_revision").length ?? 0,
    completed: tasks?.filter((t) => t.status === "completed").length ?? 0,
  };

  const taskFilterOptions = [
    { key: "all", label: "All", count: taskCounts.all },
    { key: "pending", label: "To Do", count: taskCounts.pending },
    { key: "in_progress", label: "In Progress", count: taskCounts.in_progress },
    { key: "under_review", label: "Under Review", count: taskCounts.under_review },
    { key: "needs_revision", label: "Needs Revision", count: taskCounts.needs_revision },
    { key: "completed", label: "Completed", count: taskCounts.completed },
  ];

  // One shared 3-dot menu for a manuscript row (used by both the table and the mobile cards)
  const renderManuscriptMenu = (d: Deliverable) => {
    const chNum = chapterOf(d.phase);
    const cp = chNum ? progress.chapters[chNum - 1] : null;
    const isLatest = !!cp && cp.latestId === d._id;
    const deleteLocked =
      (cp?.status === "approved" || d.status === "approved") && !isAdmin;
    const canView = isPdf(d.fileName) || isOffice(d.fileName);
    const canEdit = isOffice(d.fileName) && isLatest && !isArchived;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="p-2 rounded-md hover:bg-muted transition-colors"
            aria-label="Manuscript actions"
          >
            <MoreVertical className="h-4 w-4 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem disabled={!canView} onClick={() => viewDocument(d)}>
            <Eye className="h-4 w-4" /> View Manuscript
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canEdit} onClick={() => startEdit(d)}>
            <Pencil className="h-4 w-4" /> Edit
          </DropdownMenuItem>
          {isPdf(d.fileName) && (
            <DropdownMenuItem
              onClick={() =>
                setOfficeDoc({
                  fileName: d.fileName,
                  storageId: d.storageId!,
                  deliverableId: d._id,
                  phase: d.phase,
                  mode: "view",
                })
              }
            >
              Open in OnlyOffice
            </DropdownMenuItem>
          )}
          {!isPdf(d.fileName) && <DownloadItem storageId={d.storageId} />}
          {deleteLocked ? (
            <DropdownMenuItem disabled className="text-muted-foreground">
              Delete (locked)
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={(e) => e.preventDefault()}
            >
              <DeleteDeliverable
                deliverableId={d._id}
                fileName={d.fileName}
                trigger={<span className="w-full text-sm">Delete</span>}
              />
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const imradButtonLabel = startingImrad
    ? "Creating..."
    : !canStartImrad
      ? imradSubmission?.status === "student_editing"
        ? "Open/Edit"
        : "View"
      : "Start Process";
  const imradButtonDisabled =
    startingImrad ||
    (canStartImrad && !imradProgress?.unlockedAt) ||
    (!canStartImrad && !imradSubmission?.fileUrl);
  const imradButtonClass = canStartImrad
    ? "rounded-lg bg-blue-600 text-white hover:bg-blue-700"
    : "rounded-lg";
  const imradStatusText = imradSubmission
    ? canSubmitImrad
      ? "Ready to submit"
      : getImradStatusLabel(
          imradSubmission.status,
          imradSubmission.revisionTarget,
          !!imradSubmission.verificationComment
        )
    : "Ready to start";
  const imradNeedsChanges =
    imradSubmission?.status === "student_editing" &&
    !!imradSubmission.verificationComment &&
    !canSubmitImrad;
  const imradBadgeClass = imradNeedsChanges
    ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
    : "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300";
  const imradHint = imradNeedsChanges
    ? imradSubmission?.verificationComment ??
      "All parts are written. Apply the requested changes, then resubmit."
    : null;

  return (
    <div className="w-full min-w-0 max-w-full space-y-6">
      {/* Banner */}
      {showBanner && (
        <div className="relative isolate overflow-hidden rounded-2xl bg-linear-to-r from-blue-100 via-blue-50 to-sky-100 dark:from-blue-950/60 dark:via-blue-950/30 dark:to-slate-900 p-6 lg:p-8">
          <div className="relative z-10">
            <h1 className="text-2xl lg:text-3xl font-bold text-foreground">
              Manuscript &amp; Task Management
            </h1>
            <p className="text-sm lg:text-base text-muted-foreground mt-2">
              Manage your manuscript and keep track of your assigned tasks.
            </p>
          </div>
          <UploadCloud
            aria-hidden
            strokeWidth={1.4}
            className="pointer-events-none absolute right-8 top-1/2 hidden h-28 w-28 -translate-y-1/2 text-blue-300/70 dark:text-blue-800/60 sm:block"
          />
        </div>
      )}

      {/* Upload section */}
      {showUpload && (
        <div className={`${CARD} p-5 lg:p-6 space-y-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-foreground">Upload New Document</h2>
              <p className="text-sm text-muted-foreground">
                Upload a new version or chapter manuscript for adviser review.
              </p>
            </div>
            <button
              type="button"
              onClick={closeUpload}
              aria-label="Close upload"
              className="p-1.5 rounded-md hover:bg-muted transition-colors"
            >
              <X className="h-5 w-5 text-muted-foreground" />
            </button>
          </div>

          <div className="space-y-2">
            <label className="text-foreground text-sm font-medium">Select Chapter</label>
            <SelectDemo value={phase} onValueChange={setPhase} />
            {uploadHint && (
              <div
                className={`flex items-start gap-2 rounded-xl p-3 text-xs leading-relaxed ${
                  proposalLocked
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                    : alreadyApproved
                      ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"
                      : "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
                }`}
              >
                {alreadyApproved && !proposalLocked ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{uploadHint}</span>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-foreground text-sm font-medium">Select File</label>
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`cursor-pointer rounded-2xl border-2 border-dashed flex items-center justify-center p-8 transition-colors ${
                dragging
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-950/30"
                  : "border-border hover:border-blue-400 hover:bg-blue-50/50 dark:hover:bg-blue-950/20"
              }`}
            >
              <div className="flex flex-col items-center justify-center text-center">
                {file ? (
                  <>
                    <div className={`flex h-16 w-16 items-center justify-center rounded-full ${fileStyle(file.name).wrap}`}>
                      <FileText className="h-8 w-8" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-foreground break-all">{file.name}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {(file.size / (1024 * 1024)).toFixed(2)} MB • Click to select a different file
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300">
                      <UploadCloud className="h-8 w-8" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-foreground">
                      Click to select a file, or drag and drop here
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Accepts PDF, DOC, DOCX, XLSX, PPTX, or ZIP (max 50MB)
                    </p>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xlsx,.pptx,.zip"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            {file ? (
              <button
                type="button"
                onClick={() => setFile(null)}
                className="text-xs text-muted-foreground hover:text-destructive transition-colors"
              >
                Clear selected file
              </button>
            ) : <div />}

            <div className="flex items-center gap-2">
              <Button variant="outline" className="rounded-lg" onClick={closeUpload} disabled={uploading}>
                Cancel
              </Button>
              <Button
                onClick={handleUpload}
                disabled={!file || !phase || uploading || alreadyApproved || proposalLocked}
                className="rounded-lg gap-2 bg-blue-600 text-white hover:bg-blue-700"
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                {uploading ? "Uploading..." : "Upload Deliverable"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MY MANUSCRIPT */}
      <div className={`${CARD} p-5 lg:p-6`}>
        <div className="flex items-center gap-3">
          <FileText className="h-7 w-7 text-blue-600" />
          <h2 className="text-xl font-semibold text-foreground">My Manuscript</h2>
        </div>

        <div className="mt-5">
          {deliverables === undefined ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
            </div>
          ) : (
            <>
              {/* Phones and small tablets: one card per chapter */}
              <div className="space-y-3 md:hidden">
                {manuscriptChapterRows.map(({ phase, uploadPhase, deliverable: d }) => {
                  if (!d) {
                    return (
                      <div key={phase} className="flex items-center gap-3 rounded-xl border p-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <FileText className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{phase}</p>
                          <p className="text-xs text-muted-foreground">No submission yet</p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-lg"
                          onClick={() => {
                            setPhase(uploadPhase);
                            setShowUpload(true);
                          }}
                          disabled={showUpload}
                        >
                          Upload
                        </Button>
                      </div>
                    );
                  }

                  const fs = fileStyle(d.fileName);
                  const FileTypeIcon = fs.icon;
                  const chNum = chapterOf(d.phase);
                  const cp = chNum ? progress.chapters[chNum - 1] : null;
                  const isLatest = !!cp && cp.latestId === d._id;
                  const StatusIcon = getStatusIcon(d.status);
                  const canView = isPdf(d.fileName) || isOffice(d.fileName);
                  
                  return (
                    <div
                      key={d._id}
                      className={`rounded-xl border p-3 ${chNum && !isLatest ? "opacity-60" : ""}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${fs.wrap}`}>
                          <FileTypeIcon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{phase}</p>
                          <p className="truncate text-xs text-muted-foreground">{d.fileName}</p>
                        </div>
                        {renderManuscriptMenu(d)}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className={VERSION_PILL}>
                          v{d.version}
                          {d.versionLabel && ` (${d.versionLabel})`}
                        </span>
                        <span className={`${BADGE_BASE} ${getStatusBadge(d.status)}`}>
                          <StatusIcon className="h-3.5 w-3.5" />
                          {getStatusLabel(d.status)}
                        </span>
                      </div>
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {formatDateTime(d.uploadedAt)}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-3 w-full rounded-lg"
                        disabled={!canView}
                        onClick={() => viewDocument(d)}
                      >
                        View
                      </Button>
                    </div>
                  );
                })}

                {showImradRow && (
                  <div className="rounded-xl border bg-blue-500/5 p-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          Team IMRaD document
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {imradSubmission?.fileName ?? "IMRaD Conversion"}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <span className={`${BADGE_BASE} ${imradBadgeClass}`}>
                        {imradStatusText}
                      </span>
                      {imradHint && (
                        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                          {imradHint}
                        </p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant={canStartImrad ? "default" : "outline"}
                      className={`mt-3 w-full ${imradButtonClass}`}
                      disabled={imradButtonDisabled}
                      onClick={canStartImrad ? () => void startImradProcess() : openImradDocument}
                    >
                      {imradButtonLabel}
                    </Button>
                    {canSubmitImrad && (
                      <Button
                        size="sm"
                        className="mt-2 w-full"
                        onClick={openImradSubmitDialog}
                      >
                        Submit to {imradSubmitTarget}
                      </Button>
                    )}
                    <div className="mt-3 border-t pt-3">
                      <ImradProgressSummary completedParts={imradSubmission?.completedParts ?? []} />
                    </div>
                  </div>
                )}
              </div>

              {/* Tablets and desktops: table with a visible primary action + a menu for the rest */}
              <div className="hidden max-w-full overflow-x-auto rounded-xl border md:block">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className={TH}>Document Name</th>
                      <th className={TH}>Version</th>
                      <th className={`${TH} hidden lg:table-cell`}>Last Updated</th>
                      <th className={TH}>Status</th>
                      <th className={`${TH} text-right`}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {manuscriptChapterRows.map(({ phase, uploadPhase, deliverable: d }) => {
                      if (!d) {
                         const locked = (chapterOf(uploadPhase) ?? 0) >= 4 && !proposalDone;
                        return (
                          <tr key={phase} className="border-t">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                  <FileText className="h-5 w-5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-medium text-foreground">{phase}</p>
                                  <p className="text-xs text-muted-foreground">No submission yet</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">-</td>
                            <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">-</td>
                            <td className="px-4 py-3 text-muted-foreground">-</td>
                            <td className="px-4 py-3 text-right">
  {locked ? (
    <Button size="sm" variant="outline" className="rounded-lg gap-1.5" disabled>
      <Lock className="h-3.5 w-3.5" /> Locked
    </Button>
  ) : (
    <Button
      size="sm"
      variant="outline"
      className="rounded-lg"
      onClick={() => {
        setPhase(uploadPhase);
        setShowUpload(true);
      }}
      disabled={showUpload || isArchived}
    >
      Upload
    </Button>
  )}
</td>
                          </tr>
                        );
                      }

                      const fs = fileStyle(d.fileName);
                      const FileTypeIcon = fs.icon;
                      const chNum = chapterOf(d.phase);
                      const cp = chNum ? progress.chapters[chNum - 1] : null;
                      const isLatest = !!cp && cp.latestId === d._id;
                      const StatusIcon = getStatusIcon(d.status);
                      const canView = isPdf(d.fileName) || isOffice(d.fileName);
                      return (
                        <tr key={d._id} className={`border-t ${chNum && !isLatest ? "opacity-60" : ""}`}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${fs.wrap}`}>
                                <FileTypeIcon className="h-5 w-5" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-foreground">{phase}</p>
                                <p className="truncate max-w-48 text-xs text-muted-foreground lg:max-w-64">
                                  {d.fileName}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={VERSION_PILL}>
                              v{d.version}
                              {d.versionLabel && ` (${d.versionLabel})`}
                            </span>
                          </td>
                          <td className="hidden px-4 py-3 text-foreground whitespace-nowrap lg:table-cell">
                            <span className="inline-flex items-center gap-2">
                              <CalendarDays className="h-4 w-4 text-muted-foreground" />
                              {formatDateTime(d.uploadedAt)}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`${BADGE_BASE} ${getStatusBadge(d.status)}`}>
                              <StatusIcon className="h-3.5 w-3.5" />
                              {getStatusLabel(d.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1">
                              {renderManuscriptMenu(d)}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {showImradRow && (
                      <>
                        <tr className="border-t bg-blue-500/5">
                          <td className="px-4 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-300">
                                <FileText className="h-5 w-5" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-foreground">Team IMRaD document</p>
                                <p className="truncate max-w-48 text-xs text-muted-foreground lg:max-w-64">
                                  {imradSubmission?.fileName ?? "IMRaD Conversion"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-xs text-muted-foreground">Combined</span>
                          </td>
                          <td className="hidden px-4 py-3 whitespace-nowrap text-foreground lg:table-cell">
                            {imradSubmission?.savedAt ? (
                              <span className="inline-flex items-center gap-2">
                                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                                {formatDateTime(new Date(imradSubmission.savedAt).toISOString())}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`${BADGE_BASE} ${imradBadgeClass}`}>
                              {imradStatusText}
                            </span>
                            {imradHint && (
                              <p className="mt-1 max-w-64 text-xs text-amber-700 dark:text-amber-300">
                                {imradHint}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <Button
                                size="sm"
                                variant={canStartImrad ? "default" : "outline"}
                                className={imradButtonClass}
                                disabled={imradButtonDisabled}
                                onClick={canStartImrad ? () => void startImradProcess() : openImradDocument}
                              >
                                {imradButtonLabel}
                              </Button>
                              {canSubmitImrad && (
                                <Button size="sm" onClick={openImradSubmitDialog}>
                                  Submit to {imradSubmitTarget}
                                </Button>
                              )}
                            </div>
</td>
                        </tr>
                        <tr className="border-t">
                          <td colSpan={5} className="px-4 py-3">
                            <ImradProgressSummary completedParts={imradSubmission?.completedParts ?? []} />
                          </td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* MY TASKS */}
      <div id="my-tasks" className={`${CARD} p-5 lg:p-6 scroll-mt-4`}>
        <div className="flex items-center gap-3">
          <CheckSquare className="h-7 w-7 text-blue-600" />
          <h2 className="text-xl font-semibold text-foreground">My Tasks</h2>
        </div>

        <Tabs value={taskFilter} onValueChange={setTaskFilter} className="mt-4 min-w-0 gap-4">
          {/* The tab strip scrolls sideways on its own, so it never widens the page */}
          <div className="max-w-full overflow-x-auto pb-1">
            <TabsList className="w-max justify-start rounded-xl p-1">
              {taskFilterOptions.map((opt) => (
                <TabsTrigger
                  key={opt.key}
                  value={opt.key}
                  className="flex-none gap-1.5 rounded-lg px-4 text-sm whitespace-nowrap data-[state=active]:bg-blue-100 data-[state=active]:text-blue-700 dark:data-[state=active]:bg-blue-950 dark:data-[state=active]:text-blue-300"
                >
                  {opt.label}
                  <span className="rounded-full bg-background/70 px-1.5 text-xs tabular-nums">
                    {opt.count}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          {/* The active tab always matches taskFilter, so one TabsContent is enough */}
          <TabsContent value={taskFilter} className="min-w-0">
            {tasks === undefined ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              </div>
            ) : filteredTasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center rounded-xl border border-dashed">
                <CheckSquare className="h-12 w-12 text-muted-foreground/40 mb-3" />
                <p className="font-medium text-foreground">
                  {taskFilter === "all" ? "No tasks assigned yet" : "No tasks in this category"}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  {taskFilter === "all"
                    ? "Tasks will be assigned by your instructor as the project progresses."
                    : "Try choosing another filter option above."}
                </p>
              </div>
            ) : (
              <div className="max-w-full overflow-x-auto rounded-xl border">
                <table className="w-full min-w-205 text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className={TH}>Task Title</th>
                      <th className={TH}>Description</th>
                      <th className={TH}>Due Date</th>
                      {hasPriority && <th className={TH}>Priority</th>}
                      <th className={TH}>Status</th>
                      <th className={`${TH} text-right`}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTasks.map((task) => {
                      const priority = getPriority(task);
                      return (
                        <tr key={task._id} className="border-t align-middle">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              {task.status === "completed" ? (
                                <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600" />
                              ) : (
                                <span className="h-3 w-3 shrink-0 rounded-full bg-blue-600" />
                              )}
                              <span className="font-medium text-foreground">{task.title}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            <p>{task.description}</p>
                            <p className="mt-0.5 text-xs">
                              {task.assignedTo} · {task.targetRole ?? "All Roles"}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-foreground whitespace-nowrap">
                            <span className="inline-flex items-center gap-2">
                              <CalendarDays className="h-4 w-4 text-muted-foreground" />
                              {formatDate(task.dueDate)}
                            </span>
                          </td>
                          {hasPriority && (
                            <td className="px-4 py-3">
                              {priority ? (
                                <span className={`${BADGE_BASE} capitalize ${priorityBadge(priority)}`}>
                                  {priority}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <span className={`${BADGE_BASE} ${getTaskBadge(task.status)}`}>
                              <span className={`h-2 w-2 rounded-full ${getTaskDot(task.status)}`} />
                              {getTaskLabel(task.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-end">
                              <TaskActions
                                status={task.status}
                                onChange={(s) => changeTaskStatus(task._id, s)}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>

      {/* PDF viewer */}
      <PDFViewer
        open={!!selectedDeliverable && typeof fileUrl === "string" && fileUrl.startsWith("http")}
        fileUrl={fileUrl ?? ""}
        fileName={selectedDeliverable?.fileName ?? ""}
        deliverableId={selectedDeliverable?.deliverableId as Id<"deliverables"> | undefined}
        initialPage={selectedDeliverable?.initialPage ?? 1}
        onClose={() => setSelectedDeliverable(null)}
      />

      {/* OnlyOffice editor */}
      {officeDoc && resolvedOfficeUrl && (
        <OnlyOfficeEditor
          fileId={`${officeDoc.deliverableId}-${officeDoc.storageId}${officeDoc.mode === "view" ? "-view2" : ""}`}
          deliverableId={officeDoc.deliverableId}
          capstoneProjectId={capstoneProjectId}
          fileName={officeDoc.fileName}
          fileUrl={resolvedOfficeUrl}
          phase={officeDoc.phase}
          deliverables={deliverables ?? []}
          workspaceSidebar
          workspaceReadOnly={isArchived}
          onSelectChapter={selectChapter}
          onCompareVersion={compareVersion}
          onGetDraftStorageId={getDraftStorageIdForCompare}
          mode={officeDoc.mode}
          userId={user?.id}
          userName={user?.fullName ?? undefined}
          docKey={officeDoc.draft?.docKey}
          draftId={officeDoc.draft?.id}
          draftSessionRevision={officeDoc.draft?.sessionRevision}
          baseVersion={officeDoc.draft?.baseVersion}
          onSubmit={officeDoc.draft ? submitDraft : undefined}
          onEditorReady={() => setIsRestoringEditor(false)}
          onEditorError={() => setIsRestoringEditor(false)}
          onClose={closeEditor}
        />
      )}
      {activeImradEditor && (
        <div className="fixed inset-0 z-100 flex h-dvh w-screen bg-background">
          <AdminImradOnlyOffice
            audience="student"
            canEdit={
              (imradProgress?.submission?.status ??
                activeImradEditor.status) === "student_editing"
            }
            teamName={imradProgress?.teamName ?? "Capstone team"}
            projectTitle={imradProgress?.projectTitle ?? "IMRaD"}
            submissionId={activeImradEditor.submissionId}
            completedParts={
              imradProgress?.submission?.completedParts ??
              activeImradEditor.completedParts
            }
            fileId={activeImradEditor.storageId}
            fileName={activeImradEditor.fileName}
            fileUrl={activeImradEditor.fileUrl}
            userId={user?.id}
            userName={user?.fullName ?? undefined}
            onClose={() => setActiveImradEditor(null)}
          />
        </div>
      )}
      <Dialog
        open={showImradSubmitDialog}
        onOpenChange={(open) => {
          if (!submittingImrad) setShowImradSubmitDialog(open);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Submit IMRaD to {imradSubmitTarget}</DialogTitle>
            <DialogDescription>
            Add the abstract and at least three keywords from your completed IMRaD document.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="imrad-abstract" className="text-sm font-medium">
                Abstract
              </label>
              <Textarea
                id="imrad-abstract"
                rows={6}
                value={imradAbstract}
                onChange={(event) => {
                  const nextAbstract = event.target.value;
                  const nextWordCount = countImradAbstractWords(nextAbstract);
                  if (
                    nextWordCount > IMRAD_ABSTRACT_MAX_WORDS &&
                    nextAbstract.length >= imradAbstract.length
                  ) {
                    setImradSubmitError(
                      `The abstract cannot exceed ${IMRAD_ABSTRACT_MAX_WORDS} words.`
                    );
                    return;
                  }
                  setImradAbstract(nextAbstract);
                  setImradSubmitError("");
                }}
                aria-invalid={
                  (!!imradSubmitError && !imradAbstract.trim()) ||
                  imradAbstractWordCount > IMRAD_ABSTRACT_MAX_WORDS
                }
              />
              <p
                className={`text-right text-xs ${
                  imradAbstractWordCount > IMRAD_ABSTRACT_MAX_WORDS
                    ? "text-destructive"
                    : "text-muted-foreground"
                }`}
              >
                {imradAbstractWordCount} / {IMRAD_ABSTRACT_MAX_WORDS} words
              </p>
            </div>
            <div className="space-y-2">
              <label htmlFor="imrad-keywords" className="text-sm font-medium">
                Keywords
              </label>
              <Input
                id="imrad-keywords"
                value={imradKeywordsText}
                onChange={(event) => {
                  setImradKeywordsText(event.target.value);
                  setImradSubmitError("");
                }}
                placeholder="e.g. data privacy, mobile application, analytics"
                aria-invalid={
                  !!imradSubmitError &&
                  imradKeywordsText.split(",").filter((keyword) => keyword.trim()).length < 3
                }
              />
              <p className="text-xs text-muted-foreground">
                Separate keywords with commas. At least 3 are required.
              </p>
            </div>
          </div>
          {imradSubmitError && (
            <p role="alert" className="text-sm text-destructive">
              {imradSubmitError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submittingImrad}
              onClick={() => setShowImradSubmitDialog(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                submittingImrad ||
                imradAbstractWordCount > IMRAD_ABSTRACT_MAX_WORDS
              }
              onClick={() => void submitImradForInstructor()}
            >
              {submittingImrad ? "Submitting..." : `Submit to ${imradSubmitTarget}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {isRestoringEditor && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/80 text-white">
          <div className="text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin" />
            <p className="mt-3 text-sm">Restoring your document workspace…</p>
          </div>
        </div>
      )}
    </div>
  );
}