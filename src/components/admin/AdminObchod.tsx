"use client";

import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  createEmptyExperience,
  createInitialVoucherSettings,
  MAX_AMOUNT_SLOTS,
  type AdminExperienceForm,
  type AdminVoucherSettings,
} from "@/data/admin-voucher-settings";
import { formatCzk, type ExperienceGalleryImage, type VoucherPdfPlacement } from "@/data/vouchers";
import { canEditShopSettings } from "@/lib/auth";
import { shopSupportsGoldenAmount } from "@/lib/voucher-design";
import { AdminAmountSettingsDrawer } from "./AdminAmountSettingsDrawer";
import { AdminExperienceSettingsDrawer } from "./AdminExperienceSettingsDrawer";
import {
  AdminSkeletonAmountGrid,
  AdminSkeletonBone,
  AdminSkeletonExperienceRows,
} from "./AdminSkeleton";
import { AdminSelect } from "./AdminSelect";
import { useAdminUser } from "./AdminUserProvider";
import { IconPlus } from "./icons";

type ActiveAmountTarget = {
  design: "classic" | "golden";
  slot: number | "custom";
};

const VALIDITY_OPTIONS = [
  { value: "6", label: "6 měsíců (do konce měsíce)" },
  { value: "12", label: "12 měsíců (do konce měsíce)" },
  { value: "24", label: "24 měsíců (do konce měsíce)" },
];

const AUTOSAVE_DELAY_MS = 900;
const TOAST_MS = 3400;

type SaveStatus = "saved" | "dirty" | "saving";

function serializeSettings(settings: AdminVoucherSettings) {
  return JSON.stringify(settings);
}

function formatAmountDisplay(amount: number | null) {
  if (amount === null) return "-";
  return amount
    .toLocaleString("cs-CZ")
    .replace(/[\u00A0\u202F\u2009]/g, " ");
}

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

function UnsavedChangesDialog({
  onDiscard,
  onSave,
  onCancel,
}: {
  onDiscard: () => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="admin-confirm-root"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        className="admin-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="admin-unsaved-title"
        aria-describedby="admin-unsaved-desc"
      >
        <h2 id="admin-unsaved-title">Neuložené změny</h2>
        <p id="admin-unsaved-desc">
          Máte neuložené změny. Chcete je před odchodem uložit, nebo zahodit?
        </p>
        <div className="admin-confirm-actions">
          <button type="button" className="admin-outline-btn" onClick={onDiscard}>
            Zahodit
          </button>
          <button type="button" className="admin-primary-btn" onClick={onSave}>
            Uložit
          </button>
        </div>
      </div>
    </div>
  );
}

function SaveStatusBadge({ status }: { status: SaveStatus }) {
  const label =
    status === "saving"
      ? "Ukládání…"
      : status === "dirty"
        ? "Neuložené změny"
        : "Uloženo";

  return (
    <p className={`admin-save-status is-${status}`} aria-live="polite">
      {status === "saved" ? (
        <svg
          className="admin-save-status-icon"
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden
        >
          <path
            d="M2.5 7.2 5.4 10.1 11.5 3.9"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
      <span>{label}</span>
    </p>
  );
}

export function AdminObchod({
  shopId = "lss",
  shopName = "Long Story Short",
}: {
  shopId?: string;
  shopName?: string;
} = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAdminUser();
  const canEdit = canEditShopSettings(user.role);
  const fallbackSettings = useRef(createInitialVoucherSettings(shopId)).current;

  const [settings, setSettings] = useState<AdminVoucherSettings>(fallbackSettings);
  const [savedSettings, setSavedSettings] =
    useState<AdminVoucherSettings>(fallbackSettings);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [activeExperienceId, setActiveExperienceId] = useState<string | null>(null);
  const [pendingExperience, setPendingExperience] = useState<AdminExperienceForm | null>(
    null,
  );
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastLeaving, setToastLeaving] = useState(false);
  const [activeAmountSlot, setActiveAmountSlot] =
    useState<ActiveAmountTarget | null>(null);
  const supportsGolden = shopSupportsGoldenAmount(shopId);
  const draggingIndexRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const savedSettingsRef = useRef(savedSettings);
  const saveStatusRef = useRef(saveStatus);
  const autosaveTimerRef = useRef<number | null>(null);
  const savingTimerRef = useRef<number | null>(null);
  const skipAutosaveRef = useRef(false);

  settingsRef.current = settings;
  savedSettingsRef.current = savedSettings;
  saveStatusRef.current = saveStatus;

  const activeExperience =
    pendingExperience ??
    settings.experiences.find((experience) => experience.id === activeExperienceId) ??
    null;

  const hasUnsavedChanges = useCallback(() => {
    return (
      serializeSettings(settingsRef.current) !==
      serializeSettings(savedSettingsRef.current)
    );
  }, []);

  const showSavedToast = useCallback(() => {
    setToastLeaving(false);
    setToastVisible(true);
  }, []);

  useEffect(() => {
    if (!toastVisible) return;

    const leaveTimer = window.setTimeout(() => setToastLeaving(true), TOAST_MS - 280);
    const hideTimer = window.setTimeout(() => {
      setToastVisible(false);
      setToastLeaving(false);
    }, TOAST_MS);

    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(hideTimer);
    };
  }, [toastVisible]);

  const clearAutosaveTimers = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (savingTimerRef.current !== null) {
      window.clearTimeout(savingTimerRef.current);
      savingTimerRef.current = null;
    }
  }, []);

  const saveToServer = useCallback(
    async (snapshot: AdminVoucherSettings) => {
      const response = await fetch("/api/voucher-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: snapshot, shopId }),
      });

      const data = (await response.json().catch(() => null)) as {
        settings?: AdminVoucherSettings;
        error?: string;
      } | null;

      if (!response.ok || !data?.settings) {
        throw new Error(data?.error || "Nastavení se nepodařilo uložit.");
      }

      setSavedSettings(data.settings);
      if (
        serializeSettings(settingsRef.current) === serializeSettings(data.settings)
      ) {
        setSaveStatus("saved");
      } else {
        setSaveStatus("dirty");
      }
      showSavedToast();
    },
    [showSavedToast, shopId],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        const response = await fetch(
          `/api/voucher-settings?shop=${encodeURIComponent(shopId)}`,
        );
        const data = (await response.json().catch(() => null)) as {
          settings?: AdminVoucherSettings;
          error?: string;
        } | null;

        if (!response.ok || !data?.settings) {
          throw new Error(data?.error || "Nepodařilo se načíst nastavení.");
        }

        if (cancelled) return;
        setSettings(data.settings);
        setSavedSettings(data.settings);
        setLoadError(null);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Nepodařilo se načíst nastavení z databáze.",
        );
      } finally {
        if (!cancelled) setHydrated(true);
      }
    }

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [shopId]);

  const flushSave = useCallback(async () => {
    clearAutosaveTimers();
    const snapshot = settingsRef.current;
    setSaveStatus("saving");
    try {
      await saveToServer(snapshot);
    } catch (err) {
      setSaveStatus("dirty");
      setLoadError(
        err instanceof Error ? err.message : "Nastavení se nepodařilo uložit.",
      );
      throw err;
    }
  }, [clearAutosaveTimers, saveToServer]);

  useEffect(() => {
    if (!hydrated || !canEdit) return;
    if (skipAutosaveRef.current) return;

    if (serializeSettings(settings) === serializeSettings(savedSettings)) {
      setSaveStatus("saved");
      return;
    }

    setSaveStatus("dirty");
    clearAutosaveTimers();

    autosaveTimerRef.current = window.setTimeout(() => {
      const snapshot = settingsRef.current;
      setSaveStatus("saving");
      void saveToServer(snapshot).catch((err) => {
        setSaveStatus("dirty");
        setLoadError(
          err instanceof Error ? err.message : "Nastavení se nepodařilo uložit.",
        );
      });
      autosaveTimerRef.current = null;
    }, AUTOSAVE_DELAY_MS);

    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [
    settings,
    savedSettings,
    hydrated,
    canEdit,
    clearAutosaveTimers,
    saveToServer,
  ]);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!hasUnsavedChanges() && saveStatusRef.current !== "saving") return;
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    function onDocumentClick(event: MouseEvent) {
      if (!hasUnsavedChanges() && saveStatusRef.current !== "saving") return;
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:")) return;

      let nextPath = href;
      try {
        const url = new URL(href, window.location.origin);
        if (url.origin !== window.location.origin) return;
        nextPath = `${url.pathname}${url.search}${url.hash}`;
      } catch {
        return;
      }

      if (nextPath === pathname) return;

      event.preventDefault();
      event.stopPropagation();
      setPendingHref(nextPath);
      setLeaveConfirmOpen(true);
    }

    document.addEventListener("click", onDocumentClick, true);
    return () => document.removeEventListener("click", onDocumentClick, true);
  }, [hasUnsavedChanges, pathname]);

  function navigateAway(href: string) {
    setLeaveConfirmOpen(false);
    setPendingHref(null);
    router.push(href);
  }

  async function handleLeaveSave() {
    if (!pendingHref) return;
    const href = pendingHref;
    try {
      await flushSave();
      navigateAway(href);
    } catch {
      setLeaveConfirmOpen(false);
      setPendingHref(null);
    }
  }

  function handleLeaveDiscard() {
    if (!pendingHref) return;
    const href = pendingHref;
    clearAutosaveTimers();
    setSettings(savedSettingsRef.current);
    setSaveStatus("saved");
    navigateAway(href);
  }

  async function saveExperience(updated: AdminExperienceForm) {
    const snapshot: AdminVoucherSettings = {
      ...settingsRef.current,
      experiences: pendingExperience
        ? [...settingsRef.current.experiences, updated]
        : settingsRef.current.experiences.map((experience) =>
            experience.id === updated.id ? updated : experience,
          ),
    };

    skipAutosaveRef.current = true;
    setSettings(snapshot);
    setPendingExperience(null);
    setActiveExperienceId(null);
    clearAutosaveTimers();
    setSaveStatus("saving");

    try {
      await saveToServer(snapshot);
      setLoadError(null);
    } catch (err) {
      setSaveStatus("dirty");
      setLoadError(
        err instanceof Error ? err.message : "Nastavení se nepodařilo uložit.",
      );
    } finally {
      skipAutosaveRef.current = false;
    }
  }

  async function deleteExperience(experienceId: string) {
    if (pendingExperience) {
      setPendingExperience(null);
      setActiveExperienceId(null);
      return;
    }

    const snapshot: AdminVoucherSettings = {
      ...settingsRef.current,
      experiences: settingsRef.current.experiences.filter(
        (experience) => experience.id !== experienceId,
      ),
    };

    skipAutosaveRef.current = true;
    setSettings(snapshot);
    setActiveExperienceId(null);
    clearAutosaveTimers();
    setSaveStatus("saving");

    try {
      await saveToServer(snapshot);
      setLoadError(null);
    } catch (err) {
      setSaveStatus("dirty");
      setLoadError(
        err instanceof Error ? err.message : "Nastavení se nepodařilo uložit.",
      );
    } finally {
      skipAutosaveRef.current = false;
    }
  }

  function openAddExperience() {
    const created = createEmptyExperience();
    setPendingExperience(created);
    setActiveExperienceId(created.id);
  }

  function closeExperienceDrawer() {
    setPendingExperience(null);
    setActiveExperienceId(null);
  }

  function handleExperienceDragStart(index: number, event: DragEvent<HTMLButtonElement>) {
    draggingIndexRef.current = index;
    setDraggingIndex(index);
    setDragOverIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));

    const row = event.currentTarget.closest(".admin-experience-row");
    if (row instanceof HTMLElement) {
      const rect = row.getBoundingClientRect();
      const ghost = row.cloneNode(true) as HTMLElement;
      ghost.classList.add("admin-experience-drag-ghost");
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

  function handleExperienceDragOver(targetIndex: number, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const sourceIndex = draggingIndexRef.current;
    if (sourceIndex === null) return;

    setDragOverIndex(targetIndex);
    if (sourceIndex === targetIndex) return;

    setSettings((current) => {
      const experiences = [...current.experiences];
      const [moved] = experiences.splice(sourceIndex, 1);
      experiences.splice(targetIndex, 0, moved);
      return { ...current, experiences };
    });
    draggingIndexRef.current = targetIndex;
    setDraggingIndex(targetIndex);
  }

  function clearExperienceDragState() {
    draggingIndexRef.current = null;
    setDraggingIndex(null);
    setDragOverIndex(null);
  }

  function handleExperienceDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    clearExperienceDragState();
  }

  return (
    <div className={canEdit ? "admin-obchod" : "admin-obchod is-readonly"}>
      <div className="admin-page-head admin-obchod-head">
        <div className="admin-obchod-nav">
          <Link href="/admin/obchody" className="admin-text-link admin-obchod-back">
            <MaskIcon src="/icons/arrow-left.svg" />
            Obchody
          </Link>
          {canEdit ? <SaveStatusBadge status={saveStatus} /> : null}
        </div>
        <h1>{shopName}</h1>
        <p className="admin-obchod-lead admin-obchod-lead-full">
          {canEdit
            ? "Spravujte zážitkové varianty, částky a společná pravidla. Změny se ukládají automaticky."
            : "Náhled nastavení obchodu. Úpravy může provádět jen vlastník."}
        </p>
        <p className="admin-obchod-lead admin-obchod-lead-short">
          {canEdit
            ? "Varianty, částky a pravidla. Ukládá se automaticky."
            : "Náhled nastavení. Úpravy jen vlastník."}
        </p>
        {loadError ? <p className="admin-inline-error">{loadError}</p> : null}
      </div>

      <section className="admin-panel admin-shop-panel">
        <h2>Obecné</h2>
        <p className="admin-section-lead">
          Platnost platí pro všechny varianty poukazů a vždy končí posledním dnem
          měsíce (např. nákup 5. 12. → platnost do 31. 12. za rok). Kódy mají
          celkem 7 znaků včetně prefixu (LSSXXXX / BCXXXXX), bez pomlčky.
        </p>

        <div className="admin-field-row">
          <div className="admin-field">
            <span>Platnost poukazu</span>
            {!hydrated ? (
              <AdminSkeletonBone className="admin-skeleton-control" />
            ) : (
              <AdminSelect
                ariaLabel="Platnost poukazu"
                value={String(settings.validityMonths)}
                options={VALIDITY_OPTIONS}
                onChange={(value) =>
                  setSettings((current) => ({
                    ...current,
                    validityMonths: Number(value),
                  }))
                }
              />
            )}
          </div>
        </div>
      </section>

      <section className="admin-panel admin-shop-panel">
        <h2>Zážitkové varianty</h2>
        <p className="admin-section-lead">
          Přetáhněte varianty pro změnu pořadí. Kliknutím upravíte texty, galerii, odkazy a PDF
          šablonu.
        </p>

        {!hydrated ? <AdminSkeletonExperienceRows rows={3} /> : null}

        <div
          className="admin-experience-list"
          hidden={!hydrated}
          aria-hidden={!hydrated}
        >
          {settings.experiences.map((experience, index) => {
            const isVariantActive = experience.active !== false;
            return (
            <div
              key={experience.id}
              className={[
                "admin-experience-row",
                activeExperienceId === experience.id ? "is-active" : "",
                !isVariantActive ? "is-inactive" : "",
                draggingIndex === index ? "is-dragging" : "",
                dragOverIndex === index && draggingIndex !== null ? "is-drop-target" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onDragOver={(event) => handleExperienceDragOver(index, event)}
              onDrop={handleExperienceDrop}
            >
              <button
                type="button"
                className="admin-experience-drag-handle"
                draggable
                aria-label={`Přetáhnout variantu ${experience.title}`}
                onClick={(event) => event.stopPropagation()}
                onDragStart={(event) => handleExperienceDragStart(index, event)}
                onDragEnd={clearExperienceDragState}
              >
                <MaskIcon src="/icons/drag.svg" />
              </button>

              <button
                type="button"
                className="admin-experience-row-open"
                onClick={() => {
                  setPendingExperience(null);
                  setActiveExperienceId(experience.id);
                }}
              >
                <div className="admin-experience-row-copy">
                  <strong>{experience.title}</strong>
                  <span>
                    {experience.subtitle || "Bez krátkého popisu"}
                    {" · "}
                    {formatCzk(experience.price)}
                    {" · "}
                    {experience.suitableFor || "-"}
                  </span>
                </div>
                <span
                  className={
                    isVariantActive
                      ? "admin-status is-active"
                      : "admin-status is-inactive"
                  }
                >
                  {isVariantActive ? "Aktivní" : "Neaktivní"}
                </span>
                <MaskIcon src="/icons/Edit.svg" />
              </button>
            </div>
            );
          })}

          <button
            type="button"
            className="admin-experience-row admin-experience-row-add"
            onClick={openAddExperience}
          >
            <span className="admin-experience-row-add-label">
              <IconPlus className="admin-page-head-btn-icon" />
              <span className="admin-page-head-btn-label">Přidat variantu</span>
            </span>
          </button>
        </div>
      </section>

      <section className="admin-panel admin-shop-panel">
        <h2>Varianty na částku</h2>
        <p className="admin-section-lead">
          Klasické a zlaté částky jsou oddělené. Až {MAX_AMOUNT_SLOTS} pevných
          částek + vlastní u každé sady.
        </p>

        <h3 className="admin-subsection-title">Klasické částky</h3>
        {!hydrated ? <AdminSkeletonAmountGrid slots={5} /> : null}
        <div
          className="admin-amount-grid"
          hidden={!hydrated}
          aria-hidden={!hydrated}
        >
          {settings.amountSlots.map((amount, index) => (
            <div key={`amount-slot-${index}`} className="admin-amount-slot">
              <div className="admin-amount-slot-head">
                <span>Částka {index + 1}</span>
              </div>
              <div className="admin-amount-slot-controls">
                <div
                  className="admin-field-control is-locked has-suffix admin-amount-slot-input"
                  aria-label={`Klasická částka ${index + 1}`}
                >
                  <span className="admin-field-control-value">
                    {formatAmountDisplay(amount)}
                  </span>
                  <span className="admin-field-control-suffix">Kč</span>
                </div>
                <button
                  type="button"
                  className="admin-amount-slot-edit"
                  aria-label={`Upravit klasickou částku ${index + 1}`}
                  onClick={() =>
                    setActiveAmountSlot({ design: "classic", slot: index })
                  }
                >
                  <MaskIcon src="/icons/Edit.svg" />
                </button>
              </div>
            </div>
          ))}

          <div className="admin-amount-slot admin-amount-slot-custom">
            <div className="admin-amount-slot-head">
              <span>Vlastní</span>
            </div>
            <div className="admin-amount-slot-controls">
              <div
                className="admin-field-control is-locked admin-amount-slot-input"
                aria-label="Vlastní klasická částka"
              >
                <span className="admin-field-control-value">Vlastní</span>
              </div>
              <button
                type="button"
                className="admin-amount-slot-edit"
                aria-label="Upravit vlastní klasickou částku"
                onClick={() =>
                  setActiveAmountSlot({ design: "classic", slot: "custom" })
                }
              >
                <MaskIcon src="/icons/Edit.svg" />
              </button>
            </div>
          </div>
        </div>

        <div className="admin-field" style={{ marginTop: 20 }}>
          <span className="admin-field-label">Podmínky uplatnění (klasická částka)</span>
          <textarea
            className="admin-textarea-compact"
            value={settings.amountPreviews.classicCustomTerms ?? ""}
            rows={2}
            placeholder="Volitelné. Když vyplníte, nahradí výchozí podmínky na PDF u klasické částky."
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                amountPreviews: {
                  ...current.amountPreviews,
                  classicCustomTerms: event.target.value,
                },
              }))
            }
          />
          <p className="admin-field-hint">
            Oddělujte odstavce prázdným řádkem. Prázdné = výchozí text obchodu.
          </p>
        </div>

        {supportsGolden ? (
          <>
            <div
              className="admin-toggle-block"
              style={{ marginTop: 24, marginBottom: 8 }}
            >
              <div className="admin-toggle-head">
                <div>
                  <strong>Zlatý univerzál v nabídce shopu</strong>
                  <p className="admin-field-hint" style={{ margin: "0.35rem 0 0" }}>
                    Vypněte po Vánocích / konci limitované edice. Ruční vystavení u
                    Bistra zůstává zakázané.
                  </p>
                </div>
                <button
                  type="button"
                  className={
                    settings.amountPreviews.goldenEnabled !== false
                      ? "admin-switch is-on"
                      : "admin-switch"
                  }
                  aria-pressed={settings.amountPreviews.goldenEnabled !== false}
                  aria-label="Zlatý univerzál v nabídce shopu"
                  onClick={() => {
                    const turningOff =
                      settings.amountPreviews.goldenEnabled !== false;
                    setSettings((current) => ({
                      ...current,
                      amountPreviews: {
                        ...current.amountPreviews,
                        goldenEnabled:
                          current.amountPreviews.goldenEnabled === false,
                      },
                    }));
                    if (turningOff) {
                      setActiveAmountSlot((current) =>
                        current?.design === "golden" ? null : current,
                      );
                    }
                  }}
                >
                  <span aria-hidden />
                </button>
              </div>
            </div>

            {settings.amountPreviews.goldenEnabled !== false ? (
              <>
                <h3 className="admin-subsection-title">
                  Zlatý univerzál — částky
                </h3>
                <div className="admin-amount-grid">
                  {(settings.goldenAmountSlots ?? settings.amountSlots).map(
                    (amount, index) => (
                      <div
                        key={`golden-slot-${index}`}
                        className="admin-amount-slot"
                      >
                        <div className="admin-amount-slot-head">
                          <span>Částka {index + 1}</span>
                        </div>
                        <div className="admin-amount-slot-controls">
                          <div
                            className="admin-field-control is-locked has-suffix admin-amount-slot-input"
                            aria-label={`Zlatá částka ${index + 1}`}
                          >
                            <span className="admin-field-control-value">
                              {formatAmountDisplay(amount)}
                            </span>
                            <span className="admin-field-control-suffix">
                              Kč
                            </span>
                          </div>
                          <button
                            type="button"
                            className="admin-amount-slot-edit"
                            aria-label={`Upravit zlatou částku ${index + 1}`}
                            onClick={() =>
                              setActiveAmountSlot({
                                design: "golden",
                                slot: index,
                              })
                            }
                          >
                            <MaskIcon src="/icons/Edit.svg" />
                          </button>
                        </div>
                      </div>
                    ),
                  )}

                  <div className="admin-amount-slot admin-amount-slot-custom">
                    <div className="admin-amount-slot-head">
                      <span>Vlastní</span>
                      <span
                        className={
                          settings.amountPreviews.goldenCustomActive !== false
                            ? "admin-status is-active"
                            : "admin-status is-inactive"
                        }
                      >
                        {settings.amountPreviews.goldenCustomActive !== false
                          ? "V shopu"
                          : "Skrytá"}
                      </span>
                    </div>
                    <div className="admin-amount-slot-controls">
                      <div
                        className="admin-field-control is-locked admin-amount-slot-input"
                        aria-label="Vlastní zlatá částka"
                      >
                        <span className="admin-field-control-value">
                          Vlastní
                        </span>
                      </div>
                      <button
                        type="button"
                        className="admin-amount-slot-edit"
                        aria-label="Upravit vlastní zlatou částku"
                        onClick={() =>
                          setActiveAmountSlot({
                            design: "golden",
                            slot: "custom",
                          })
                        }
                      >
                        <MaskIcon src="/icons/Edit.svg" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="admin-toggle-block" style={{ marginTop: 12 }}>
                  <div className="admin-toggle-head">
                    <strong>Vlastní částka u zlaťáku ve shopu</strong>
                    <button
                      type="button"
                      className={
                        settings.amountPreviews.goldenCustomActive !== false
                          ? "admin-switch is-on"
                          : "admin-switch"
                      }
                      aria-pressed={
                        settings.amountPreviews.goldenCustomActive !== false
                      }
                      aria-label="Vlastní částka u zlaťáku"
                      onClick={() =>
                        setSettings((current) => ({
                          ...current,
                          amountPreviews: {
                            ...current.amountPreviews,
                            goldenCustomActive:
                              current.amountPreviews.goldenCustomActive ===
                              false,
                          },
                        }))
                      }
                    >
                      <span aria-hidden />
                    </button>
                  </div>
                </div>

                <div className="admin-field" style={{ marginTop: 12 }}>
                  <span className="admin-field-label">
                    Podmínky uplatnění (Zlatý univerzál)
                  </span>
                  <textarea
                    className="admin-textarea-compact"
                    value={settings.amountPreviews.goldenCustomTerms ?? ""}
                    rows={2}
                    placeholder="Volitelné. Když vyplníte, nahradí výchozí zlaté podmínky na PDF."
                    onChange={(event) =>
                      setSettings((current) => ({
                        ...current,
                        amountPreviews: {
                          ...current.amountPreviews,
                          goldenCustomTerms: event.target.value,
                        },
                      }))
                    }
                  />
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="admin-panel admin-shop-panel">
        <h2>Způsoby doručení</h2>
        <p className="admin-section-lead">
          Zapněte metody ve widgetu. Po zapnutí se rozbalí nastavení příplatku.
          Alespoň jedna metoda musí zůstat aktivní. U jednotlivých zážitků můžete
          doručení dál omezit (např. jen vyzvednutí na recepci).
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
            const enabled = settings.deliveryMethods[method.key];
            const enabledCount = [
              settings.deliveryMethods.email,
              settings.deliveryMethods.post,
              settings.deliveryMethods.pickup,
            ].filter(Boolean).length;
            const lockedOn = enabled && enabledCount <= 1;

            return (
              <div
                key={method.key}
                className={
                  enabled
                    ? "admin-toggle-block is-open"
                    : "admin-toggle-block"
                }
              >
                <div className="admin-toggle-head">
                  <div>
                    <strong>{method.title}</strong>
                    <p>{method.description}</p>
                  </div>
                  <button
                    type="button"
                    className={
                      enabled ? "admin-switch is-on" : "admin-switch"
                    }
                    aria-pressed={enabled}
                    aria-expanded={enabled}
                    aria-controls={`delivery-fee-${method.key}`}
                    aria-label={`${method.title}: ${enabled ? "zapnuto" : "vypnuto"}`}
                    disabled={lockedOn}
                    title={
                      lockedOn
                        ? "Alespoň jedna metoda musí zůstat zapnutá."
                        : undefined
                    }
                    onClick={() => {
                      setSettings((current) => {
                        const nextValue = !current.deliveryMethods[method.key];
                        const nextMethods = {
                          ...current.deliveryMethods,
                          [method.key]: nextValue,
                        };
                        if (
                          !nextMethods.email &&
                          !nextMethods.post &&
                          !nextMethods.pickup
                        ) {
                          return current;
                        }
                        return {
                          ...current,
                          deliveryMethods: nextMethods,
                        };
                      });
                    }}
                  >
                    <span aria-hidden />
                  </button>
                </div>

                <div
                  className={
                    enabled
                      ? "admin-delivery-accordion-shell is-open"
                      : "admin-delivery-accordion-shell"
                  }
                >
                  <div className="admin-delivery-accordion-clip">
                    <div
                      id={`delivery-fee-${method.key}`}
                      className="admin-delivery-accordion"
                      aria-hidden={!enabled}
                      inert={!enabled ? true : undefined}
                    >
                      {method.key === "email" ? (
                        <p className="admin-delivery-fee-note">
                          E-mail je vždy zdarma - žádný příplatek.
                        </p>
                      ) : null}

                      {method.key === "pickup" ? (
                        <label className="admin-field">
                          <span>Příplatek za vyzvednutí</span>
                          <div className="admin-field-control has-suffix">
                            <input
                              type="text"
                              inputMode="numeric"
                              tabIndex={enabled ? undefined : -1}
                              value={
                                settings.pickupFee === 0
                                  ? "0"
                                  : String(settings.pickupFee || "")
                              }
                              aria-label="Příplatek za vyzvednutí na recepci"
                              onChange={(event) => {
                                const digits = event.target.value.replace(
                                  /\D/g,
                                  "",
                                );
                                setSettings((current) => ({
                                  ...current,
                                  pickupFee:
                                    digits === "" ? 0 : Number(digits),
                                }));
                              }}
                            />
                            <span
                              className="admin-field-control-suffix"
                              aria-hidden
                            >
                              Kč
                            </span>
                          </div>
                          <em>Dárkové balení při vyzvednutí na pobočce.</em>
                        </label>
                      ) : null}

                      {method.key === "post" ? (
                        <div className="admin-field-row">
                          <label className="admin-field">
                            <span>Pošta ČR</span>
                            <div className="admin-field-control has-suffix">
                              <input
                                type="text"
                                inputMode="numeric"
                                tabIndex={enabled ? undefined : -1}
                                value={
                                  settings.postShippingFee === 0
                                    ? "0"
                                    : String(settings.postShippingFee || "")
                                }
                                aria-label="Příplatek za odeslání poštou v ČR"
                                onChange={(event) => {
                                  const digits = event.target.value.replace(
                                    /\D/g,
                                    "",
                                  );
                                  setSettings((current) => ({
                                    ...current,
                                    postShippingFee:
                                      digits === "" ? 0 : Number(digits),
                                  }));
                                }}
                              />
                              <span
                                className="admin-field-control-suffix"
                                aria-hidden
                              >
                                Kč
                              </span>
                            </div>
                            <em>Poštovné a balné po České republice.</em>
                          </label>

                          <label className="admin-field">
                            <span>Pošta Slovensko</span>
                            <div className="admin-field-control has-suffix">
                              <input
                                type="text"
                                inputMode="numeric"
                                tabIndex={enabled ? undefined : -1}
                                value={
                                  settings.postShippingFeeSk === 0
                                    ? "0"
                                    : String(settings.postShippingFeeSk || "")
                                }
                                aria-label="Příplatek za odeslání poštou na Slovensko"
                                onChange={(event) => {
                                  const digits = event.target.value.replace(
                                    /\D/g,
                                    "",
                                  );
                                  setSettings((current) => ({
                                    ...current,
                                    postShippingFeeSk:
                                      digits === "" ? 0 : Number(digits),
                                  }));
                                }}
                              />
                              <span
                                className="admin-field-control-suffix"
                                aria-hidden
                              >
                                Kč
                              </span>
                            </div>
                            <em>Poštovné a balné na Slovensko.</em>
                          </label>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {activeExperience ? (
        <AdminExperienceSettingsDrawer
          shopId={shopId}
          experience={activeExperience}
          isNew={pendingExperience !== null}
          onClose={closeExperienceDrawer}
          onSave={(experience) => {
            void saveExperience(experience);
          }}
          onDelete={() => {
            void deleteExperience(activeExperience.id);
          }}
        />
      ) : null}

      {activeAmountSlot !== null ? (
        <AdminAmountSettingsDrawer
          shopId={shopId}
          slotKey={
            activeAmountSlot.slot === "custom"
              ? "custom"
              : activeAmountSlot.slot
          }
          slotLabel={
            activeAmountSlot.design === "golden"
              ? activeAmountSlot.slot === "custom"
                ? "Zlatý · vlastní částka"
                : `Zlatý · částka ${activeAmountSlot.slot + 1}`
              : activeAmountSlot.slot === "custom"
                ? "Vlastní částka"
                : `Částka ${activeAmountSlot.slot + 1}`
          }
          amount={
            activeAmountSlot.slot === "custom"
              ? null
              : activeAmountSlot.design === "golden"
                ? (settings.goldenAmountSlots?.[activeAmountSlot.slot] ??
                  null)
                : settings.amountSlots[activeAmountSlot.slot]
          }
          preview={
            activeAmountSlot.design === "golden"
              ? settings.amountPreviews.goldenPreview
              : activeAmountSlot.slot === "custom"
                ? settings.amountPreviews.customPreview
                : settings.amountPreviews.slotPreviews[activeAmountSlot.slot]
          }
          pdf={
            activeAmountSlot.design === "golden"
              ? null
              : activeAmountSlot.slot === "custom"
                ? settings.amountPreviews.customPdf ?? null
                : settings.amountPreviews.slotPdfs?.[activeAmountSlot.slot] ??
                  null
          }
          onClose={() => setActiveAmountSlot(null)}
          onSave={({ amount, preview, pdf }) => {
            const target = activeAmountSlot;
            if (target.design === "golden") {
              setSettings((current) => {
                const slots = [
                  ...(current.goldenAmountSlots ??
                    current.amountSlots.map(() => null)),
                ];
                if (target.slot !== "custom") {
                  slots[target.slot] = amount;
                }
                return {
                  ...current,
                  goldenAmountSlots: slots,
                  amountPreviews: {
                    ...current.amountPreviews,
                    goldenPreview: preview,
                    goldenAmountSlots: slots,
                    goldenCustomActive:
                      target.slot === "custom"
                        ? true
                        : current.amountPreviews.goldenCustomActive,
                  },
                };
              });
              return;
            }

            if (target.slot === "custom") {
              setSettings((current) => ({
                ...current,
                amountPreviews: {
                  ...current.amountPreviews,
                  customPreview: preview,
                  customPdf: pdf,
                  customActive: true,
                },
              }));
              return;
            }

            setSettings((current) => ({
              ...current,
              amountSlots: current.amountSlots.map((slot, slotIndex) =>
                slotIndex === target.slot ? amount : slot,
              ),
              amountPreviews: {
                ...current.amountPreviews,
                slotPreviews: current.amountPreviews.slotPreviews.map(
                  (slotPreview, slotIndex) =>
                    slotIndex === target.slot ? preview : slotPreview,
                ),
                slotPdfs: (
                  current.amountPreviews.slotPdfs ?? [null, null, null, null]
                ).map((slotPdf, slotIndex) =>
                  slotIndex === target.slot ? pdf : slotPdf,
                ),
                slotActive: (
                  current.amountPreviews.slotActive ?? [true, true, true, true]
                ).map(() => true),
              },
            }));
          }}
        />
      ) : null}

      {leaveConfirmOpen ? (
        <UnsavedChangesDialog
          onCancel={() => {
            setLeaveConfirmOpen(false);
            setPendingHref(null);
          }}
          onDiscard={handleLeaveDiscard}
          onSave={() => {
            void handleLeaveSave();
          }}
        />
      ) : null}

      {toastVisible ? (
        <div
          className={toastLeaving ? "admin-toast is-leaving" : "admin-toast"}
          role="status"
          aria-live="polite"
        >
          <span className="admin-toast-check" aria-hidden>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3.2 8.2 6.4 11.4 12.8 4.6"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div className="admin-toast-copy">
            <strong>Změny byly uloženy</strong>
            <span>Nastavení poukazů bylo uloženo.</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
