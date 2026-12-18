"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, type DragEvent } from "react";
import {
  DEFAULT_DELIVERY_METHODS,
  DEFAULT_EXPERIENCE_VAT,
  MAX_CHECKOUT_PREVIEW_IMAGES,
  MAX_GALLERY_IMAGES,
  formatCodePositionLabel,
  normalizeDeliveryMethods,
  type AdminExperienceForm,
  type DeliveryMethodId,
  type DeliveryMethodsSettings,
  type ExperiencePdfTemplate,
  type ExperienceVatSettings,
  type VoucherCodePosition,
} from "@/data/admin-voucher-settings";
import type { ExperienceGalleryImage } from "@/data/vouchers";
import { formatCzk } from "@/data/vouchers";
import {
  experienceSupportsNightsPerCode,
  experienceSupportsSeatQuantity,
  NIGHTS_PER_CODE_MAX,
  NIGHTS_PER_CODE_MIN,
  normalizeNightsPerCode,
} from "@/lib/voucher-redemption";
import { AdminDismissButton } from "./AdminDismissButton";
import { AdminPdfCodePositionEditor } from "./AdminPdfCodePositionEditor";
import { AdminPdfQrPositionEditor } from "./AdminPdfQrPositionEditor";
import { IconPlus, IconSave } from "./icons";

const DRAWER_ANIMATION_MS = 220;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

function MaskIcon({ src }: { src: string }) {
  return (
    <span
      className="admin-mask-icon"
      style={{
        WebkitMaskImage: `url(${src})`,
        maskImage: `url(${src})`,
      }}
      aria-hidden
    />
  );
}

function PlusIcon() {
  return <IconPlus className="admin-page-head-btn-icon" />;
}

function TargetIcon() {
  return (
    <svg
      className="admin-page-head-btn-icon"
      width="14"
      height="14"
      viewBox="0 0 256 256"
      fill="currentColor"
      aria-hidden
    >
      <path d="M221.87,83.16A104.1,104.1,0,1,1,195.67,49l22.67-22.68a8,8,0,0,1,11.32,11.32l-96,96a8,8,0,0,1-11.32-11.32l27.72-27.72a40,40,0,1,0,17.87,31.09,8,8,0,1,1,16-.9,56,56,0,1,1-22.38-41.65L184.3,60.39a87.88,87.88,0,1,0,23.13,29.67,8,8,0,0,1,14.44-6.9Z" />
    </svg>
  );
}

function FieldTooltip({ text }: { text: string }) {
  return (
    <span className="admin-field-tooltip">
      <button
        type="button"
        className="admin-field-tooltip-trigger"
        aria-label="Zobrazit nápovědu"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.75C6.89137 2.75 2.75 6.89137 2.75 12C2.75 17.1086 6.89137 21.25 12 21.25C17.1086 21.25 21.25 17.1086 21.25 12C21.25 6.89137 17.1086 2.75 12 2.75ZM1.25 12C1.25 6.06294 6.06294 1.25 12 1.25C17.9371 1.25 22.75 6.06294 22.75 12C22.75 17.9371 17.9371 22.75 12 22.75C6.06294 22.75 1.25 17.9371 1.25 12ZM12 7.75C11.3787 7.75 10.875 8.25368 10.875 8.875C10.875 9.28921 10.5392 9.625 10.125 9.625C9.71079 9.625 9.375 9.28921 9.375 8.875C9.375 7.42525 10.5503 6.25 12 6.25C13.4497 6.25 14.625 7.42525 14.625 8.875C14.625 9.83834 14.1056 10.6796 13.3353 11.1354C13.1385 11.2518 12.9761 11.3789 12.8703 11.5036C12.7675 11.6246 12.75 11.7036 12.75 11.75V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V11.75C11.25 11.2441 11.4715 10.8336 11.7266 10.533C11.9786 10.236 12.2929 10.0092 12.5715 9.84439C12.9044 9.64739 13.125 9.28655 13.125 8.875C13.125 8.25368 12.6213 7.75 12 7.75ZM12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z"
            fill="currentColor"
          />
        </svg>
      </button>
      <span className="admin-field-tooltip-bubble" role="tooltip">
        {text}
      </span>
    </span>
  );
}

function GalleryLightbox({
  image,
  onClose,
}: {
  image: ExperienceGalleryImage;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="admin-gallery-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={image.alt}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="admin-gallery-lightbox-toolbar">
        <AdminDismissButton label="Zavřít náhled" onClick={onClose} />
      </div>
      <button
        type="button"
        className="admin-gallery-lightbox-frame"
        aria-label={image.alt}
        onClick={onClose}
      >
        <Image
          src={image.src}
          alt={image.alt}
          width={1600}
          height={1200}
          className="admin-gallery-lightbox-image"
        />
      </button>
    </div>
  );
}

function PdfPreviewLightbox({
  pdf,
  onClose,
}: {
  pdf: ExperiencePdfTemplate;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="admin-pdf-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Náhled ${pdf.fileName}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="admin-pdf-lightbox-panel">
        <div className="admin-pdf-lightbox-toolbar">
          <p className="admin-pdf-lightbox-title">{pdf.fileName}</p>
          <div className="admin-pdf-lightbox-actions">
            <a
              href={pdf.url}
              target="_blank"
              rel="noreferrer"
              className="admin-outline-btn"
            >
              Otevřít v novém okně
            </a>
            <AdminDismissButton label="Zavřít náhled PDF" onClick={onClose} />
          </div>
        </div>
        <iframe
          src={pdf.url}
          title={pdf.fileName}
          className="admin-pdf-lightbox-frame"
        />
      </div>
    </div>
  );
}

export function AdminExperienceSettingsDrawer({
  shopId = "lss",
  experience,
  isNew = false,
  onClose,
  onSave,
  onDelete,
}: {
  shopId?: string;
  experience: AdminExperienceForm;
  isNew?: boolean;
  onClose: () => void;
  onSave: (experience: AdminExperienceForm) => void;
  onDelete?: () => void;
}) {
  const usesHardcodedA4 =
    shopId === "lss" || shopId === "bistrocentral";
  const [isClosing, setIsClosing] = useState(false);
  const [draft, setDraft] = useState(experience);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [previewDraggingIndex, setPreviewDraggingIndex] = useState<number | null>(
    null,
  );
  const [previewDragOverIndex, setPreviewDragOverIndex] = useState<number | null>(
    null,
  );
  const [lightboxImage, setLightboxImage] = useState<ExperienceGalleryImage | null>(null);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [a4PreviewOpen, setA4PreviewOpen] = useState(false);
  const [codeEditorOpen, setCodeEditorOpen] = useState(false);
  const [qrEditorOpen, setQrEditorOpen] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [uploadingPreview, setUploadingPreview] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [galleryDropActive, setGalleryDropActive] = useState(false);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const previewInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const galleryInputId = useId();
  const previewInputId = useId();
  const pdfInputId = useId();
  const draggingIndexRef = useRef<number | null>(null);
  const previewDraggingIndexRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Jen při přepnutí varianty - ne při každém novém settings objektu z rodiče
  // (autosave / load by jinak tiše přepsaly lokální galerii).
  useEffect(() => {
    setDraft({
      ...experience,
      active: experience.active !== false,
      redeemablePieces: experience.redeemablePieces ?? null,
      nightsPerCode: experience.nightsPerCode ?? null,
      customTerms: experience.customTerms ?? null,
      vat: experience.vat ?? { ...DEFAULT_EXPERIENCE_VAT },
      deliveryMethods: normalizeDeliveryMethods(
        experience.deliveryMethods,
        DEFAULT_DELIVERY_METHODS,
      ),
      checkoutPreview: experience.checkoutPreview ?? [],
    });
    setGalleryError(null);
    setPreviewError(null);
    setPdfError(null);
    setUploadingGallery(false);
    setUploadingPreview(false);
    setUploadingPdf(false);
    setPdfPreviewOpen(false);
    setCodeEditorOpen(false);
    setQrEditorOpen(false);
  }, [experience.id]);

  const requestClose = useCallback(() => {
    setIsClosing(true);
  }, []);

  useEffect(() => {
    if (!isClosing) return;

    const timer = window.setTimeout(onClose, DRAWER_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [isClosing, onClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !lightboxImage &&
        !pdfPreviewOpen &&
        !a4PreviewOpen &&
        !codeEditorOpen &&
        !qrEditorOpen
      ) {
        requestClose();
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    lightboxImage,
    pdfPreviewOpen,
    a4PreviewOpen,
    codeEditorOpen,
    qrEditorOpen,
    requestClose,
  ]);

  const a4PreviewUrl = (() => {
    const params = new URLSearchParams({
      shopId,
      kind: "experience",
      title: draft.title.trim() || "Dárkový poukaz",
      amount: String(Math.max(1, draft.price || 1)),
    });
    return `/api/admin/a4-voucher-preview?${params.toString()}`;
  })();

  function updateDraft(patch: Partial<AdminExperienceForm>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function updateVat(patch: Partial<ExperienceVatSettings>) {
    setDraft((current) => ({
      ...current,
      vat: { ...(current.vat ?? DEFAULT_EXPERIENCE_VAT), ...patch },
    }));
  }

  function toggleDeliveryMethod(key: DeliveryMethodId) {
    setDraft((current) => {
      const methods = normalizeDeliveryMethods(
        current.deliveryMethods,
        DEFAULT_DELIVERY_METHODS,
      );
      const nextValue = !methods[key];
      const nextMethods: DeliveryMethodsSettings = {
        ...methods,
        [key]: nextValue,
      };
      if (!nextMethods.email && !nextMethods.post && !nextMethods.pickup) {
        return current;
      }
      return { ...current, deliveryMethods: nextMethods };
    });
  }

  function updateLink(index: number, patch: Partial<AdminExperienceForm["infoLinks"][number]>) {
    setDraft((current) => ({
      ...current,
      infoLinks: current.infoLinks.map((link, linkIndex) =>
        linkIndex === index ? { ...link, ...patch } : link,
      ),
    }));
  }

  function addLink() {
    setDraft((current) => ({
      ...current,
      infoLinks: [...current.infoLinks, { label: "", href: "" }],
    }));
  }

  function removeLink(index: number) {
    setDraft((current) => ({
      ...current,
      infoLinks: current.infoLinks.filter((_, linkIndex) => linkIndex !== index),
    }));
  }

  function removeGalleryImage(index: number) {
    setDraft((current) => ({
      ...current,
      gallery: current.gallery.filter((_, imageIndex) => imageIndex !== index),
    }));
  }

  function removeCheckoutPreviewImage(index: number) {
    setDraft((current) => ({
      ...current,
      checkoutPreview: (current.checkoutPreview ?? []).filter(
        (_, imageIndex) => imageIndex !== index,
      ),
    }));
  }

  async function uploadCheckoutPreviewFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).map(
      (file) =>
        new File([file], file.name, {
          type: file.type,
          lastModified: file.lastModified,
        }),
    );

    if (files.length === 0) {
      setPreviewError("Soubor se nepodařilo načíst. Zkuste jiný obrázek.");
      return;
    }

    const current = draftRef.current;
    const preview = current.checkoutPreview ?? [];
    const remaining = MAX_CHECKOUT_PREVIEW_IMAGES - preview.length;
    if (remaining <= 0) {
      setPreviewError(
        `Náhled může mít maximálně ${MAX_CHECKOUT_PREVIEW_IMAGES} obrázky.`,
      );
      return;
    }

    const selected = files.slice(0, remaining);
    setPreviewError(null);
    setUploadingPreview(true);

    try {
      const uploaded: ExperienceGalleryImage[] = [];

      for (const file of selected) {
        const form = new FormData();
        form.append("file", file);
        form.append("experienceId", current.id);

        const response = await fetch("/api/voucher-images", {
          method: "POST",
          body: form,
        });

        const data = (await response.json().catch(() => null)) as {
          image?: ExperienceGalleryImage;
          error?: string;
        } | null;

        if (!response.ok || !data?.image) {
          throw new Error(data?.error || "Obrázek se nepodařilo nahrát.");
        }

        uploaded.push(data.image);
      }

      setDraft((latest) => ({
        ...latest,
        checkoutPreview: [...(latest.checkoutPreview ?? []), ...uploaded].slice(
          0,
          MAX_CHECKOUT_PREVIEW_IMAGES,
        ),
      }));
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : "Obrázek se nepodařilo nahrát.",
      );
    } finally {
      setUploadingPreview(false);
    }
  }

  async function uploadGalleryFiles(fileList: FileList | File[]) {
    // FileList je „live“ - zkopírujeme File objekty hned, než se input vyresetuje.
    const files = Array.from(fileList).map(
      (file) =>
        new File([file], file.name, {
          type: file.type,
          lastModified: file.lastModified,
        }),
    );

    if (files.length === 0) {
      setGalleryError("Soubor se nepodařilo načíst. Zkuste jiný obrázek.");
      return;
    }

    const current = draftRef.current;
    const remaining = MAX_GALLERY_IMAGES - current.gallery.length;
    if (remaining <= 0) {
      setGalleryError(
        `Galerie může mít maximálně ${MAX_GALLERY_IMAGES} obrázky.`,
      );
      return;
    }

    const selected = files.slice(0, remaining);
    setGalleryError(null);
    setUploadingGallery(true);

    try {
      const uploaded: ExperienceGalleryImage[] = [];

      for (const file of selected) {
        const form = new FormData();
        form.append("file", file);
        form.append("experienceId", current.id);

        const response = await fetch("/api/voucher-images", {
          method: "POST",
          body: form,
        });

        const data = (await response.json().catch(() => null)) as {
          image?: ExperienceGalleryImage;
          error?: string;
        } | null;

        if (!response.ok || !data?.image) {
          throw new Error(data?.error || "Obrázek se nepodařilo nahrát.");
        }

        uploaded.push(data.image);
      }

      setDraft((latest) => ({
        ...latest,
        gallery: [...latest.gallery, ...uploaded].slice(0, MAX_GALLERY_IMAGES),
      }));

      if (files.length > remaining) {
        setGalleryError(
          `Přidány jen ${remaining} obrázky - maximum je ${MAX_GALLERY_IMAGES}.`,
        );
      }
    } catch (err) {
      setGalleryError(
        err instanceof Error ? err.message : "Obrázek se nepodařilo nahrát.",
      );
    } finally {
      setUploadingGallery(false);
    }
  }

  async function uploadPdfFile(file: File | undefined) {
    if (!file) {
      setPdfError("Soubor se nepodařilo načíst. Zkuste jiné PDF.");
      return;
    }

    const type = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
    if (type !== "application/pdf") {
      setPdfError("Povolený formát je pouze PDF.");
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      setPdfError("PDF může mít maximálně 10 MB.");
      return;
    }

    const copied = new File([file], file.name, {
      type: "application/pdf",
      lastModified: file.lastModified,
    });

    setPdfError(null);
    setUploadingPdf(true);

    try {
      const form = new FormData();
      form.append("file", copied);
      form.append("templateKey", draftRef.current.id);

      const response = await fetch("/api/voucher-pdfs", {
        method: "POST",
        body: form,
      });

      const data = (await response.json().catch(() => null)) as {
        pdf?: ExperiencePdfTemplate;
        error?: string;
      } | null;

      if (!response.ok || !data?.pdf) {
        throw new Error(data?.error || "PDF se nepodařilo nahrát.");
      }

      setDraft((current) => ({
        ...current,
        pdfTemplate: data.pdf!,
      }));
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "PDF se nepodařilo nahrát.");
    } finally {
      setUploadingPdf(false);
    }
  }

  function removePdfTemplate() {
    setPdfPreviewOpen(false);
    setCodeEditorOpen(false);
    setQrEditorOpen(false);
    setPdfError(null);
    setDraft((current) => ({
      ...current,
      pdfTemplate: null,
      codePosition: null,
      qrPosition: null,
    }));
  }

  function removeCodePosition() {
    setCodeEditorOpen(false);
    setQrEditorOpen(false);
    setDraft((current) => ({
      ...current,
      codePosition: null,
      qrPosition: null,
    }));
  }

  function removeQrPosition() {
    setQrEditorOpen(false);
    setDraft((current) => ({
      ...current,
      qrPosition: null,
    }));
  }

  function saveCodePosition(position: VoucherCodePosition) {
    setDraft((current) => ({
      ...current,
      codePosition: position,
    }));
    setCodeEditorOpen(false);
  }

  function saveQrPosition(position: VoucherCodePosition) {
    setDraft((current) => ({
      ...current,
      qrPosition: position,
    }));
    setQrEditorOpen(false);
  }

  function handleGalleryDragStart(index: number, event: DragEvent<HTMLButtonElement>) {
    draggingIndexRef.current = index;
    setDraggingIndex(index);
    setDragOverIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));

    const item = event.currentTarget.closest(".admin-gallery-item");
    if (item instanceof HTMLElement) {
      const rect = item.getBoundingClientRect();
      const ghost = item.cloneNode(true) as HTMLElement;
      ghost.classList.add("admin-gallery-drag-ghost");
      ghost.style.position = "fixed";
      ghost.style.top = "-1000px";
      ghost.style.left = "0";
      ghost.style.width = `${rect.width}px`;
      ghost.style.pointerEvents = "none";
      document.body.appendChild(ghost);
      event.dataTransfer.setDragImage(
        ghost,
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
      window.setTimeout(() => ghost.remove(), 0);
    }
  }

  function handleGalleryDragOver(targetIndex: number, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const sourceIndex = draggingIndexRef.current;
    if (sourceIndex === null) return;

    setDragOverIndex(targetIndex);
    if (sourceIndex === targetIndex) return;

    setDraft((current) => {
      const gallery = [...current.gallery];
      const [moved] = gallery.splice(sourceIndex, 1);
      gallery.splice(targetIndex, 0, moved);
      return { ...current, gallery };
    });
    draggingIndexRef.current = targetIndex;
    setDraggingIndex(targetIndex);
  }

  function clearGalleryDragState() {
    draggingIndexRef.current = null;
    setDraggingIndex(null);
    setDragOverIndex(null);
  }

  function handleGalleryDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    clearGalleryDragState();
  }

  function handlePreviewDragStart(index: number, event: DragEvent<HTMLButtonElement>) {
    previewDraggingIndexRef.current = index;
    setPreviewDraggingIndex(index);
    setPreviewDragOverIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", `preview-${index}`);

    const item = event.currentTarget.closest(".admin-gallery-item");
    if (item instanceof HTMLElement) {
      const rect = item.getBoundingClientRect();
      const ghost = item.cloneNode(true) as HTMLElement;
      ghost.classList.add("admin-gallery-drag-ghost");
      ghost.style.position = "fixed";
      ghost.style.top = "-1000px";
      ghost.style.left = "0";
      ghost.style.width = `${rect.width}px`;
      ghost.style.pointerEvents = "none";
      document.body.appendChild(ghost);
      event.dataTransfer.setDragImage(
        ghost,
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
      window.setTimeout(() => ghost.remove(), 0);
    }
  }

  function handlePreviewDragOver(targetIndex: number, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const sourceIndex = previewDraggingIndexRef.current;
    if (sourceIndex === null) return;

    setPreviewDragOverIndex(targetIndex);
    if (sourceIndex === targetIndex) return;

    setDraft((current) => {
      const checkoutPreview = [...(current.checkoutPreview ?? [])];
      const [moved] = checkoutPreview.splice(sourceIndex, 1);
      checkoutPreview.splice(targetIndex, 0, moved);
      return { ...current, checkoutPreview };
    });
    previewDraggingIndexRef.current = targetIndex;
    setPreviewDraggingIndex(targetIndex);
  }

  function clearPreviewDragState() {
    previewDraggingIndexRef.current = null;
    setPreviewDraggingIndex(null);
    setPreviewDragOverIndex(null);
  }

  function handlePreviewDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    clearPreviewDragState();
  }

  function handleSave() {
    const vat = draft.vat ?? DEFAULT_EXPERIENCE_VAT;
    const price = Math.max(0, draft.price);
    const supportsNights = experienceSupportsNightsPerCode(draft.id);
    const supportsSeats = experienceSupportsSeatQuantity(draft.id);
    const piecesRaw =
      supportsNights || supportsSeats
        ? null
        : draft.redeemablePieces == null || draft.redeemablePieces === 0
          ? null
          : Math.round(Number(draft.redeemablePieces));
    const nightsRaw = supportsNights
      ? normalizeNightsPerCode(draft.nightsPerCode)
      : null;
    onSave({
      ...draft,
      title: draft.title.trim() || "Nová varianta",
      price,
      redeemablePieces:
        piecesRaw != null && piecesRaw >= 2 && piecesRaw <= 50
          ? piecesRaw
          : null,
      nightsPerCode: nightsRaw,
      customTerms: draft.customTerms?.trim() ? draft.customTerms.trim() : null,
      vat: {
        ...vat,
        amountA: Math.max(0, Math.min(price, vat.amountA)),
      },
      deliveryMethods: normalizeDeliveryMethods(
        draft.deliveryMethods,
        DEFAULT_DELIVERY_METHODS,
      ),
      checkoutPreview: (draft.checkoutPreview ?? []).slice(
        0,
        MAX_CHECKOUT_PREVIEW_IMAGES,
      ),
      gallery: draft.gallery.slice(0, MAX_GALLERY_IMAGES),
      infoLinks: draft.infoLinks.filter((link) => link.label.trim() || link.href.trim()),
      ...(usesHardcodedA4
        ? { pdfTemplate: null, codePosition: null, qrPosition: null }
        : {}),
    });
    requestClose();
  }

  return (
    <>
      <button
        type="button"
        className={
          isClosing
            ? "admin-voucher-drawer-backdrop is-closing"
            : "admin-voucher-drawer-backdrop"
        }
        aria-label="Zavřít nastavení zážitku"
        onClick={requestClose}
      />

      <aside
        className={
          isClosing
            ? "admin-voucher-drawer admin-settings-drawer is-closing"
            : "admin-voucher-drawer admin-settings-drawer"
        }
        role="dialog"
        aria-modal="true"
        aria-label={`Nastavení zážitku ${draft.title}`}
      >
        <div className="admin-voucher-drawer-head">
          <p className="admin-voucher-drawer-kicker">
            {isNew ? "Nová varianta" : "Zážitková varianta"}
          </p>
          <AdminDismissButton label="Zavřít nastavení" onClick={requestClose} />
        </div>

        <div className="admin-voucher-drawer-body admin-settings-drawer-body">
          <div className="admin-settings-drawer-intro">
            <h2>{draft.title.trim() || (isNew ? "Nová varianta" : draft.title)}</h2>
            <p>{formatCzk(draft.price)}</p>
          </div>

          <div className="admin-toggle-block admin-variant-active-toggle">
            <div className="admin-toggle-head">
              <strong>{draft.active !== false ? "Aktivní" : "Neaktivní"}</strong>
              <button
                type="button"
                className={draft.active !== false ? "admin-switch is-on" : "admin-switch"}
                aria-pressed={draft.active !== false}
                aria-label={`Varianta: ${draft.active !== false ? "aktivní" : "neaktivní"}`}
                onClick={() =>
                  updateDraft({ active: !(draft.active !== false) })
                }
              >
                <span aria-hidden />
              </button>
            </div>
          </div>

          <label className="admin-field">
            <span>Název služby</span>
            <input
              type="text"
              value={draft.title}
              onChange={(event) => updateDraft({ title: event.target.value })}
            />
          </label>

          <label className="admin-field">
            <span>Krátký popis</span>
            <input
              type="text"
              value={draft.subtitle}
              placeholder="Např. Dárkový poukaz, Noc v privátním pokoji"
              onChange={(event) => updateDraft({ subtitle: event.target.value })}
            />
          </label>

          <label className="admin-field">
            <span>Vhodné pro</span>
            <input
              type="text"
              value={draft.suitableFor}
              placeholder="Např. 1 osobu, 2 osoby nebo rodinu až se 3 dětmi"
              onChange={(event) => updateDraft({ suitableFor: event.target.value })}
            />
          </label>

          <label className="admin-field">
            <span>Cena varianty</span>
            <div className="admin-field-control has-suffix">
              <input
                type="text"
                inputMode="numeric"
                value={draft.price > 0 ? String(draft.price) : ""}
                placeholder="0"
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, "");
                  updateDraft({ price: digits === "" ? 0 : Number(digits) });
                }}
              />
              <span className="admin-field-control-suffix" aria-hidden>
                Kč
              </span>
            </div>
          </label>

          {experienceSupportsNightsPerCode(draft.id) ? (
            <label className="admin-field">
              <span>Počet nocí na kód</span>
              <div className="admin-field-control has-suffix">
                <input
                  type="text"
                  inputMode="numeric"
                  value={
                    draft.nightsPerCode != null
                      ? String(draft.nightsPerCode)
                      : "1"
                  }
                  placeholder="1"
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, "");
                    if (digits === "") {
                      updateDraft({ nightsPerCode: null });
                      return;
                    }
                    const n = Number(digits);
                    updateDraft({
                      nightsPerCode:
                        n < NIGHTS_PER_CODE_MIN
                          ? NIGHTS_PER_CODE_MIN
                          : n > NIGHTS_PER_CODE_MAX
                            ? NIGHTS_PER_CODE_MAX
                            : n,
                    });
                  }}
                />
                <span className="admin-field-control-suffix" aria-hidden>
                  nocí
                </span>
              </div>
              <p className="admin-field-hint">
                Kolik nocí platí jeden kód (1–{NIGHTS_PER_CODE_MAX}). Počet
                poukazů v košíku = počet kódů. Chef&apos;s Table se neřeší tady.
              </p>
            </label>
          ) : !experienceSupportsSeatQuantity(draft.id) ? (
            <label className="admin-field">
              <span>Kusové uplatnění</span>
              <div className="admin-field-control has-suffix">
                <input
                  type="text"
                  inputMode="numeric"
                  value={
                    draft.redeemablePieces != null
                      ? String(draft.redeemablePieces)
                      : ""
                  }
                  placeholder="např. 10"
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, "");
                    updateDraft({
                      redeemablePieces:
                        digits === "" ? null : Number(digits),
                    });
                  }}
                />
                <span className="admin-field-control-suffix" aria-hidden>
                  ks
                </span>
              </div>
              <p className="admin-field-hint">
                Volitelné. Např. 10 u poukazu na chleby — recepce pak odečítá
                kusy. Prázdné = uplatní se najednou.
              </p>
            </label>
          ) : null}

          <label className="admin-field">
            <span>Podmínky uplatnění</span>
            <textarea
              className="admin-textarea-compact"
              value={draft.customTerms ?? ""}
              rows={2}
              placeholder="Volitelné. Když vyplníte, nahradí výchozí podmínky na PDF."
              onChange={(event) =>
                updateDraft({ customTerms: event.target.value })
              }
            />
            <p className="admin-field-hint">
              Oddělujte odstavce prázdným řádkem. Prázdné = výchozí text obchodu.
            </p>
          </label>

          <div className="admin-field admin-vat-field">
            <span>DPH</span>
            <div
              className="admin-filters admin-filters-inline"
              role="tablist"
              aria-label="Režim DPH"
            >
              {(
                [
                  { key: "single", label: "Jedna sazba" },
                  { key: "combined", label: "Kombinovaná" },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={(draft.vat?.mode ?? "single") === item.key}
                  className={
                    (draft.vat?.mode ?? "single") === item.key
                      ? "admin-filter-chip is-active"
                      : "admin-filter-chip"
                  }
                  onClick={() => updateVat({ mode: item.key })}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {(draft.vat?.mode ?? "single") === "single" ? (
              <div className="admin-vat-single">
                <div className="admin-field">
                  <span>Sazba DPH</span>
                  <div
                    className="admin-filters admin-filters-inline"
                    role="group"
                    aria-label="Sazba DPH"
                  >
                    {(
                      [
                        { rate: 12, label: "12 %" },
                        { rate: 21, label: "21 %" },
                        { rate: null, label: "Vlastní" },
                      ] as const
                    ).map((item) => {
                      const currentRate = draft.vat?.singleRate ?? 21;
                      const isCustom = currentRate !== 12 && currentRate !== 21;
                      const isActive =
                        item.rate === null ? isCustom : currentRate === item.rate;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          className={
                            isActive
                              ? "admin-filter-chip is-active"
                              : "admin-filter-chip"
                          }
                          onClick={() =>
                            updateVat({
                              singleRate:
                                item.rate ?? (isCustom ? currentRate : 15),
                            })
                          }
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {(draft.vat?.singleRate ?? 21) !== 12 &&
                (draft.vat?.singleRate ?? 21) !== 21 ? (
                  <label className="admin-field admin-vat-custom-rate">
                    <span>Vlastní sazba</span>
                    <div className="admin-field-control has-suffix">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={
                          draft.vat?.singleRate != null
                            ? String(draft.vat.singleRate)
                            : ""
                        }
                        placeholder="0"
                        onChange={(event) => {
                          const raw = event.target.value
                            .replace(",", ".")
                            .replace(/[^\d.]/g, "");
                          const parts = raw.split(".");
                          const cleaned =
                            parts.length <= 1
                              ? raw
                              : `${parts[0]}.${parts.slice(1).join("")}`;
                          updateVat({
                            singleRate:
                              cleaned === "" || cleaned === "."
                                ? 0
                                : Number(cleaned),
                          });
                        }}
                      />
                      <span className="admin-field-control-suffix" aria-hidden>
                        %
                      </span>
                    </div>
                  </label>
                ) : null}
              </div>
            ) : (
              <div className="admin-vat-combined">
                <div className="admin-vat-combined-row">
                  <label className="admin-field">
                    <span>Sazba A</span>
                    <div className="admin-field-control has-suffix">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={String(draft.vat?.rateA ?? 12)}
                        onChange={(event) => {
                          const digits = event.target.value.replace(/\D/g, "");
                          updateVat({
                            rateA: digits === "" ? 0 : Number(digits),
                          });
                        }}
                      />
                      <span className="admin-field-control-suffix" aria-hidden>
                        %
                      </span>
                    </div>
                  </label>
                  <label className="admin-field">
                    <span>Částka A</span>
                    <div className="admin-field-control has-suffix">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={
                          (draft.vat?.amountA ?? 0) > 0
                            ? String(draft.vat?.amountA)
                            : ""
                        }
                        placeholder="0"
                        onChange={(event) => {
                          const digits = event.target.value.replace(/\D/g, "");
                          updateVat({
                            amountA: digits === "" ? 0 : Number(digits),
                          });
                        }}
                      />
                      <span className="admin-field-control-suffix" aria-hidden>
                        Kč
                      </span>
                    </div>
                  </label>
                </div>
                <label className="admin-field">
                  <span>Sazba B (zbytek)</span>
                  <div className="admin-field-control has-suffix">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={String(draft.vat?.rateB ?? 21)}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, "");
                        updateVat({
                          rateB: digits === "" ? 0 : Number(digits),
                        });
                      }}
                    />
                    <span className="admin-field-control-suffix" aria-hidden>
                      %
                    </span>
                  </div>
                </label>
                <p className="admin-field-hint">
                  Zbytek{" "}
                  {formatCzk(
                    Math.max(
                      0,
                      draft.price - Math.min(draft.price, draft.vat?.amountA ?? 0),
                    ),
                  )}{" "}
                  se daní sazbou B ({draft.vat?.rateB ?? 21} %).
                </p>
              </div>
            )}
          </div>

          <div className="admin-field">
            <span className="admin-field-label">
              Způsoby doručení
              <FieldTooltip text="U balíčkových poukazů můžete vypnout poštu nebo e-mail a nechat jen vyzvednutí na recepci. Platí průnik s globálním nastavením obchodu." />
            </span>
            <p className="admin-field-hint">
              Vyberte, které typy doručení tento produkt podporuje. Alespoň jedna
              metoda musí zůstat zapnutá.
            </p>
            <div className="admin-delivery-methods">
              {(
                [
                  {
                    key: "email" as const,
                    title: "E-mail",
                    description: "Digitální poukaz e-mailem.",
                  },
                  {
                    key: "post" as const,
                    title: "Pošta",
                    description: "Fyzické odeslání v dárkovém balení.",
                  },
                  {
                    key: "pickup" as const,
                    title: "Pobočka",
                    description: "Vyzvednutí na recepci.",
                  },
                ] as const
              ).map((method) => {
                const methods = normalizeDeliveryMethods(
                  draft.deliveryMethods,
                  DEFAULT_DELIVERY_METHODS,
                );
                const enabled = methods[method.key];
                const enabledCount = [
                  methods.email,
                  methods.post,
                  methods.pickup,
                ].filter(Boolean).length;
                const lockedOn = enabled && enabledCount <= 1;

                return (
                  <div key={method.key} className="admin-toggle-block">
                    <div className="admin-toggle-head">
                      <div>
                        <strong>{method.title}</strong>
                        <p>{method.description}</p>
                      </div>
                      <button
                        type="button"
                        className={enabled ? "admin-switch is-on" : "admin-switch"}
                        aria-pressed={enabled}
                        aria-label={`${method.title}: ${enabled ? "zapnuto" : "vypnuto"}`}
                        disabled={lockedOn}
                        title={
                          lockedOn
                            ? "Alespoň jedna metoda musí zůstat zapnutá."
                            : undefined
                        }
                        onClick={() => toggleDeliveryMethod(method.key)}
                      >
                        <span aria-hidden />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <label className="admin-field">
            <span className="admin-field-label">
              Podrobný popis
              <FieldTooltip text="Text zobrazovaný v sekci Více informací na prodejní stránce." />
            </span>
            <textarea
              rows={6}
              value={draft.description}
              onChange={(event) => updateDraft({ description: event.target.value })}
            />
          </label>

          <div className="admin-field">
            <span className="admin-field-label">
              Náhled objednávky
              <FieldTooltip text="Obrázek nahoře v checkoutu. 1 obrázek = celá šířka, 2 obrázky = rozdělení 50/50. Pořadí změníte přetažením." />
            </span>
            <div className="admin-gallery-grid admin-checkout-preview-grid">
              {(draft.checkoutPreview ?? []).map((image, index) => {
                const previewCount = (draft.checkoutPreview ?? []).length;

                return (
                  <div
                    key={`${image.src}-${index}`}
                    className={[
                      "admin-gallery-item",
                      previewDraggingIndex === index ? "is-dragging" : "",
                      previewDragOverIndex === index && previewDraggingIndex !== null
                        ? "is-drop-target"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onDragOver={(event) => handlePreviewDragOver(index, event)}
                    onDrop={handlePreviewDrop}
                  >
                    <button
                      type="button"
                      className="admin-gallery-open"
                      onClick={() => setLightboxImage(image)}
                      aria-label={`Zvětšit náhled ${index + 1}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={image.src}
                        alt={image.alt || `Náhled ${index + 1}`}
                        className="admin-gallery-image"
                        draggable={false}
                      />
                    </button>
                    {previewCount > 1 ? (
                      <button
                        type="button"
                        className="admin-gallery-drag-handle"
                        draggable
                        aria-label="Přetáhnout náhled"
                        onClick={(event) => event.stopPropagation()}
                        onDragStart={(event) => handlePreviewDragStart(index, event)}
                        onDragEnd={clearPreviewDragState}
                      >
                        <MaskIcon src="/icons/drag.svg" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="admin-gallery-remove"
                      onClick={() => removeCheckoutPreviewImage(index)}
                      aria-label={`Odebrat náhled ${index + 1}`}
                    >
                      <MaskIcon src="/icons/kos.svg" />
                    </button>
                  </div>
                );
              })}

              {(draft.checkoutPreview ?? []).length < MAX_CHECKOUT_PREVIEW_IMAGES ? (
                <label
                  className={
                    uploadingPreview
                      ? "admin-gallery-add is-uploading"
                      : "admin-gallery-add"
                  }
                  htmlFor={previewInputId}
                >
                  <input
                    id={previewInputId}
                    ref={previewInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    hidden
                    disabled={uploadingPreview}
                    onChange={(event) => {
                      const files = event.target.files;
                      if (files?.length) {
                        void uploadCheckoutPreviewFiles(files);
                      }
                      event.target.value = "";
                    }}
                  />
                  {uploadingPreview ? (
                    <span className="admin-gallery-add-label">Nahrávám…</span>
                  ) : (
                    <span className="admin-gallery-add-label">Přidat</span>
                  )}
                </label>
              ) : null}
            </div>
            {previewError ? <p className="admin-drawer-error">{previewError}</p> : null}
          </div>

          <div className="admin-field">
            <span className="admin-field-label">
              Galerie
                  <FieldTooltip
                    text={`Maximálně ${MAX_GALLERY_IMAGES} obrázky. Další přidáte přes „+“, nebo přetažením souborů. Pořadí změníte přetažením náhledů.`}
                  />
            </span>
            <div
              className={
                galleryDropActive
                  ? "admin-gallery-grid is-file-drop"
                  : "admin-gallery-grid"
              }
              onDragEnter={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setGalleryDropActive(true);
              }}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setGalleryDropActive(true);
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node)) {
                  return;
                }
                setGalleryDropActive(false);
              }}
              onDrop={(event) => {
                if (!event.dataTransfer.files?.length) {
                  handleGalleryDrop(event);
                  return;
                }
                event.preventDefault();
                setGalleryDropActive(false);
                if (uploadingGallery || draft.gallery.length >= MAX_GALLERY_IMAGES) {
                  return;
                }
                void uploadGalleryFiles(Array.from(event.dataTransfer.files));
              }}
            >
              {draft.gallery.map((image, index) => (
                <div
                  key={`${image.src}-${index}`}
                  className={[
                    "admin-gallery-item",
                    draggingIndex === index ? "is-dragging" : "",
                    dragOverIndex === index && draggingIndex !== null ? "is-drop-target" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onDragOver={(event) => {
                    if (event.dataTransfer.types.includes("Files")) {
                      event.preventDefault();
                      setGalleryDropActive(true);
                      return;
                    }
                    handleGalleryDragOver(index, event);
                  }}
                  onDrop={(event) => {
                    if (event.dataTransfer.files?.length) {
                      event.preventDefault();
                      setGalleryDropActive(false);
                      if (
                        !uploadingGallery &&
                        draft.gallery.length < MAX_GALLERY_IMAGES
                      ) {
                        void uploadGalleryFiles(Array.from(event.dataTransfer.files));
                      }
                      return;
                    }
                    handleGalleryDrop(event);
                  }}
                >
                  <button
                    type="button"
                    className="admin-gallery-open"
                    aria-label={`Zobrazit ${image.alt}`}
                    onClick={() => setLightboxImage(image)}
                  >
                    <Image
                      src={image.src}
                      alt={image.alt}
                      width={240}
                      height={240}
                      className="admin-gallery-image"
                      draggable={false}
                    />
                  </button>
                  <button
                    type="button"
                    className="admin-gallery-drag-handle"
                    draggable
                    aria-label="Přetáhnout obrázek"
                    onClick={(event) => event.stopPropagation()}
                    onDragStart={(event) => handleGalleryDragStart(index, event)}
                    onDragEnd={clearGalleryDragState}
                  >
                    <MaskIcon src="/icons/drag.svg" />
                  </button>
                  <button
                    type="button"
                    className="admin-gallery-remove"
                    aria-label="Odebrat obrázek"
                    onClick={() => removeGalleryImage(index)}
                  >
                    <MaskIcon src="/icons/kos.svg" />
                  </button>
                </div>
              ))}

              {draft.gallery.length < MAX_GALLERY_IMAGES ? (
                <label
                  className={
                    uploadingGallery
                      ? "admin-gallery-add is-uploading"
                      : "admin-gallery-add"
                  }
                  aria-label={
                    uploadingGallery ? "Nahrávám obrázek" : "Přidat obrázek"
                  }
                  aria-busy={uploadingGallery}
                >
                  <input
                    id={galleryInputId}
                    ref={galleryInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
                    multiple
                    disabled={uploadingGallery}
                    tabIndex={-1}
                    className="admin-file-input-hidden"
                    onChange={(event) => {
                      const input = event.currentTarget;
                      const files = input.files ? Array.from(input.files) : [];
                      input.value = "";
                      void uploadGalleryFiles(files);
                    }}
                  />
                  {uploadingGallery ? (
                    <span className="admin-gallery-add-label">Nahrávám…</span>
                  ) : (
                    <>
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 14 14"
                        fill="none"
                        aria-hidden
                      >
                        <path
                          d="M7 2v10M2 7h10"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                        />
                      </svg>
                      <span className="admin-gallery-add-label">Přidat</span>
                    </>
                  )}
                </label>
              ) : null}
            </div>
            {galleryError ? <p className="admin-drawer-error">{galleryError}</p> : null}
          </div>

          <div className="admin-field">
            <span className="admin-field-label">
              Odkazy
              <FieldTooltip text="Text odkazu se zobrazí zákazníkovi místo celé URL." />
            </span>
            <div className="admin-link-fields">
              {draft.infoLinks.map((link, index) => (
                <div key={`link-${index}`} className="admin-link-field-row">
                  <label className="admin-field">
                    <span>Text odkazu</span>
                    <input
                      type="text"
                      value={link.label}
                      placeholder="Eatery Bakery"
                      onChange={(event) => updateLink(index, { label: event.target.value })}
                    />
                  </label>
                  <label className="admin-field">
                    <span>URL</span>
                    <input
                      type="url"
                      value={link.href}
                      placeholder="https://www.longstoryshort.cz/..."
                      onChange={(event) => updateLink(index, { href: event.target.value })}
                    />
                  </label>
                  {draft.infoLinks.length > 1 ? (
                    <button
                      type="button"
                      className="admin-text-action is-danger admin-link-remove"
                      onClick={() => removeLink(index)}
                    >
                      Odebrat odkaz
                    </button>
                  ) : null}
                </div>
              ))}
              <button type="button" className="admin-outline-btn" onClick={addLink}>
                <IconPlus className="admin-page-head-btn-icon" />
                Přidat odkaz
              </button>
            </div>
          </div>

          {usesHardcodedA4 ? (
            <div className="admin-field">
              <span>PDF poukazu</span>
              <div className="admin-upload-zone is-compact">
                <strong>Náhled A4 doručenky</strong>
                <p className="admin-field-hint">
                  Generuje se automaticky podle názvu a ceny této varianty.
                </p>
                <button
                  type="button"
                  className="admin-outline-btn"
                  onClick={() => setA4PreviewOpen(true)}
                >
                  Zobrazit náhled
                </button>
              </div>
            </div>
          ) : (
          <div className="admin-field">
            <span>PDF šablona poukazu</span>
            <div className="admin-pdf-steps">
              <div className="admin-upload-zone is-compact">
                <strong>1. Nahrajte poukaz ve formátu PDF</strong>

                {draft.pdfTemplate ? (
                  <div className="admin-pdf-file">
                    <button
                      type="button"
                      className="admin-pdf-file-preview"
                      onClick={() => setPdfPreviewOpen(true)}
                      aria-label={`Zobrazit náhled ${draft.pdfTemplate.fileName}`}
                    >
                      <span className="admin-pdf-file-badge" aria-hidden>
                        PDF
                      </span>
                      <span className="admin-pdf-file-name">
                        {draft.pdfTemplate.fileName}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="admin-pdf-file-remove"
                      aria-label="Odebrat PDF"
                      onClick={removePdfTemplate}
                    >
                      <MaskIcon src="/icons/kos.svg" />
                    </button>
                  </div>
                ) : (
                  <label
                    className={
                      uploadingPdf
                        ? "admin-outline-btn is-uploading"
                        : "admin-outline-btn"
                    }
                    aria-busy={uploadingPdf}
                  >
                    <input
                      id={pdfInputId}
                      ref={pdfInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      disabled={uploadingPdf}
                      tabIndex={-1}
                      className="admin-file-input-hidden"
                      onChange={(event) => {
                        const input = event.currentTarget;
                        const file = input.files?.[0];
                        input.value = "";
                        void uploadPdfFile(file);
                      }}
                    />
                    {uploadingPdf ? (
                      "Nahrávám…"
                    ) : (
                      <>
                        <PlusIcon />
                        Nahrát PDF
                      </>
                    )}
                  </label>
                )}

                {pdfError ? <p className="admin-drawer-error">{pdfError}</p> : null}
              </div>
              <div
                className={
                  draft.pdfTemplate
                    ? "admin-upload-zone is-compact"
                    : "admin-upload-zone is-compact is-disabled"
                }
              >
                <strong>2. Zvolte pozici kódu na poukazu</strong>

                {draft.codePosition ? (
                  <div className="admin-pdf-file">
                    <div className="admin-pdf-file-preview is-static">
                      <span className="admin-pdf-file-badge" aria-hidden>
                        POZICE
                      </span>
                      <span className="admin-pdf-file-name">
                        {formatCodePositionLabel(draft.codePosition)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="admin-pdf-file-edit"
                      aria-label="Upravit pozici kódu"
                      onClick={() => setCodeEditorOpen(true)}
                    >
                      <MaskIcon src="/icons/Edit.svg" />
                    </button>
                    <button
                      type="button"
                      className="admin-pdf-file-remove"
                      aria-label="Odebrat pozici kódu"
                      onClick={removeCodePosition}
                    >
                      <MaskIcon src="/icons/kos.svg" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="admin-outline-btn"
                    disabled={!draft.pdfTemplate}
                    onClick={() => setCodeEditorOpen(true)}
                  >
                    <TargetIcon />
                    Nastavit pozici
                  </button>
                )}
              </div>
              <div
                className={
                  draft.codePosition
                    ? "admin-upload-zone is-compact"
                    : "admin-upload-zone is-compact is-disabled"
                }
              >
                <strong>3. Zvolte pozici QR kódu (volitelné)</strong>

                {draft.qrPosition ? (
                  <div className="admin-pdf-file">
                    <div className="admin-pdf-file-preview is-static">
                      <span className="admin-pdf-file-badge" aria-hidden>
                        QR
                      </span>
                      <span className="admin-pdf-file-name">
                        {formatCodePositionLabel(draft.qrPosition)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="admin-pdf-file-edit"
                      aria-label="Upravit pozici QR kódu"
                      disabled={!draft.codePosition}
                      onClick={() => setQrEditorOpen(true)}
                    >
                      <MaskIcon src="/icons/Edit.svg" />
                    </button>
                    <button
                      type="button"
                      className="admin-pdf-file-remove"
                      aria-label="Odebrat pozici QR kódu"
                      onClick={removeQrPosition}
                    >
                      <MaskIcon src="/icons/kos.svg" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="admin-outline-btn"
                    disabled={!draft.codePosition}
                    onClick={() => setQrEditorOpen(true)}
                  >
                    <TargetIcon />
                    Nastavit pozici
                  </button>
                )}
              </div>
            </div>
          </div>
          )}
        </div>

        <div className="admin-voucher-drawer-footer admin-settings-drawer-footer">
          {onDelete ? (
            <button
              type="button"
              className="admin-settings-drawer-delete"
              aria-label={isNew ? "Zrušit novou variantu" : "Smazat variantu"}
              title={isNew ? "Zrušit" : "Smazat"}
              onClick={() => {
                if (
                  !isNew &&
                  !window.confirm(
                    `Opravdu smazat variantu „${draft.title.trim() || "bez názvu"}“?`,
                  )
                ) {
                  return;
                }
                onDelete();
              }}
            >
              <MaskIcon src="/icons/kos.svg" />
            </button>
          ) : null}
          <button type="button" className="admin-voucher-drawer-cta" onClick={handleSave}>
            <IconSave className="admin-voucher-drawer-cta-icon" />
            Uložit
          </button>
        </div>
      </aside>

      {lightboxImage ? (
        <GalleryLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
      ) : null}

      {pdfPreviewOpen && draft.pdfTemplate ? (
        <PdfPreviewLightbox
          pdf={draft.pdfTemplate}
          onClose={() => setPdfPreviewOpen(false)}
        />
      ) : null}

      {a4PreviewOpen ? (
        <PdfPreviewLightbox
          pdf={{
            url: a4PreviewUrl,
            fileName: "Náhled A4 doručenky.pdf",
          }}
          onClose={() => setA4PreviewOpen(false)}
        />
      ) : null}

      {codeEditorOpen && draft.pdfTemplate ? (
        <AdminPdfCodePositionEditor
          pdfUrl={draft.pdfTemplate.url}
          initialPosition={draft.codePosition}
          onClose={() => setCodeEditorOpen(false)}
          onSave={saveCodePosition}
        />
      ) : null}

      {qrEditorOpen && draft.pdfTemplate ? (
        <AdminPdfQrPositionEditor
          pdfUrl={draft.pdfTemplate.url}
          initialPosition={draft.qrPosition}
          onClose={() => setQrEditorOpen(false)}
          onSave={saveQrPosition}
        />
      ) : null}
    </>
  );
}
