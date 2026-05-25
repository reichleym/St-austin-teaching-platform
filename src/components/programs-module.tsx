"use client";

import Link from "next/link";
import { FormEvent, Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ConfirmModal } from "@/components/confirm-modal";
import { ToastMessage } from "@/components/toast-message";
import { LoadingIndicator } from "@/components/loading-indicator";
import { useLanguage } from "@/components/language-provider";
import { supportedLanguages, translate, type Language } from "@/lib/i18n";
import {
  createEmptyProgramLocalizationDrafts,
  getProgramLocalizationDrafts,
  parseProgramLanguage,
  type ProgramLocalization,
} from "@/lib/programs-translations";

type AppRole = "SUPER_ADMIN" | "DEPARTMENT_HEAD" | "TEACHER" | "STUDENT" | "ADMIN";

type CourseOption = {
  id: string;
  code: string;
  title: string;
  titleFr: string | null;
  titleEs: string | null;
};

type ProgramDetails = {
  overview: string | null;
  tuitionAndFees: string | null;
  curriculum: string[];
  admissionRequirements: string[];
  careerOpportunities: string[];
};

type ProgramItem = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  programType: string | null;
  programTypeFr: string | null;
  programTypeEs: string | null;
  programDuration: string | null;
  programDurationFr: string | null;
  programDurationEs: string | null;
  degreeLevel: string | null;
  degreeLevelFr: string | null;
  degreeLevelEs: string | null;
  fieldOfStudy: string | null;
  fieldOfStudyFr: string | null;
  fieldOfStudyEs: string | null;
  sourceLanguage: string;
  translations: unknown;
  programDetails: ProgramDetails | null;
  visibility: "DRAFT" | "PUBLISHED";
  courseCount: number;
  courses: CourseOption[];
  createdAt: string;
};

type Props = {
  role: AppRole;
};

const DEGREE_LEVEL_OPTIONS = [
  "Bachelor’s Degree",
  "Master’s Degree",
  "Higher National Diploma (HND)",
  "Vocational",
] as const;
type DegreeLevelValue = (typeof DEGREE_LEVEL_OPTIONS)[number];

const DEGREE_LEVEL_OPTIONS_FR = [
  "Licence",
  "Master",
  "Diplôme National Supérieur (HND)",
  "Professionnel",
] as const;

const PROGRAM_TYPE_OPTIONS = ["ONLINE", "ON_CAMPUS"] as const;
type ProgramTypeValue = (typeof PROGRAM_TYPE_OPTIONS)[number];

const toMultilineValue = (items: string[] | undefined) => (items && items.length ? items.join("\n") : "");

const toListFromMultiline = (value: string) =>
  value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);

const coerceDegreeLevelValue = (value: string | null | undefined): DegreeLevelValue | "" =>
  value && (DEGREE_LEVEL_OPTIONS as readonly string[]).includes(value) ? (value as DegreeLevelValue) : "";

const coerceProgramTypeValue = (value: string | null | undefined): ProgramTypeValue | "" =>
  value && (PROGRAM_TYPE_OPTIONS as readonly string[]).includes(value) ? (value as ProgramTypeValue) : "";

const getProgramTypeFrLabel = (value: ProgramTypeValue) =>
  value === "ONLINE" ? translate("fr", "programType.online") : translate("fr", "programType.onCampus");

const coerceProgramTypeValueFromFr = (value: string): ProgramTypeValue | "" => {
  const normalized = value.trim();
  if (!normalized) return "";
  if (normalized === translate("fr", "programType.online")) return "ONLINE";
  if (normalized === translate("fr", "programType.onCampus")) return "ON_CAMPUS";
  return "";
};

const getProgramTypeEsLabel = (value: ProgramTypeValue) =>
  value === "ONLINE" ? translate("es", "programType.online") : translate("es", "programType.onCampus");

const coerceProgramTypeValueFromEs = (value: string): ProgramTypeValue | "" => {
  const normalized = value.trim();
  if (!normalized) return "";
  if (normalized === translate("es", "programType.online")) return "ONLINE";
  if (normalized === translate("es", "programType.onCampus")) return "ON_CAMPUS";
  return "";
};

const getDegreeLevelFrOptions = (current: string) => {
  const options = [...DEGREE_LEVEL_OPTIONS_FR] as string[];
  const normalized = current.trim();
  if (normalized && !options.includes(normalized)) {
    options.unshift(normalized);
  }
  return options;
};

export function ProgramsModule({ role }: Props) {
  const { t, language } = useLanguage();
  const isSuperAdmin = role === "SUPER_ADMIN" || role === "ADMIN";
  const canManage = isSuperAdmin;
  const initialSourceLanguage = parseProgramLanguage(language);

  const [programs, setPrograms] = useState<ProgramItem[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [editProgramId, setEditProgramId] = useState("");
  const [createSourceLanguage, setCreateSourceLanguage] = useState<Language>(initialSourceLanguage);
  const [createLocalizations, setCreateLocalizations] = useState<Record<Language, ProgramLocalization>>(
    createEmptyProgramLocalizationDrafts()
  );
  const [createVisibility, setCreateVisibility] = useState<"DRAFT" | "PUBLISHED">("DRAFT");
  const [createOverview, setCreateOverview] = useState("");
  const [createTuitionAndFees, setCreateTuitionAndFees] = useState("");
  const [createProgramType, setCreateProgramType] = useState<ProgramTypeValue | "">("");
  const [createProgramTypeFr, setCreateProgramTypeFr] = useState("");
  const [createProgramTypeEs, setCreateProgramTypeEs] = useState("");
  const [createProgramDuration, setCreateProgramDuration] = useState("");
  const [createProgramDurationFr, setCreateProgramDurationFr] = useState("");
  const [createProgramDurationEs, setCreateProgramDurationEs] = useState("");
  const [createDegreeLevel, setCreateDegreeLevel] = useState<DegreeLevelValue | "">("");
  const [createFieldOfStudy, setCreateFieldOfStudy] = useState("");
  const [createDegreeLevelFr, setCreateDegreeLevelFr] = useState("");
  const [createFieldOfStudyFr, setCreateFieldOfStudyFr] = useState("");
  const [createDegreeLevelEs, setCreateDegreeLevelEs] = useState("");
  const [createFieldOfStudyEs, setCreateFieldOfStudyEs] = useState("");
  const [createCurriculum, setCreateCurriculum] = useState("");
  const [createAdmissionRequirements, setCreateAdmissionRequirements] = useState("");
  const [createCareerOpportunities, setCreateCareerOpportunities] = useState("");
  const [createCourseIds, setCreateCourseIds] = useState<string[]>([]);
  const [createCourseSearch, setCreateCourseSearch] = useState("");
  const [createPending, setCreatePending] = useState(false);

  const [editSourceLanguage, setEditSourceLanguage] = useState<Language>(initialSourceLanguage);
  const [editLocalizations, setEditLocalizations] = useState<Record<Language, ProgramLocalization>>(
    createEmptyProgramLocalizationDrafts()
  );
  const [editVisibility, setEditVisibility] = useState<"DRAFT" | "PUBLISHED">("DRAFT");
  const [editOverview, setEditOverview] = useState("");
  const [editTuitionAndFees, setEditTuitionAndFees] = useState("");
  const [editProgramType, setEditProgramType] = useState<ProgramTypeValue | "">("");
  const [editProgramTypeFr, setEditProgramTypeFr] = useState("");
  const [editProgramTypeEs, setEditProgramTypeEs] = useState("");
  const [editProgramDuration, setEditProgramDuration] = useState("");
  const [editProgramDurationFr, setEditProgramDurationFr] = useState("");
  const [editProgramDurationEs, setEditProgramDurationEs] = useState("");
  const [editDegreeLevel, setEditDegreeLevel] = useState<DegreeLevelValue | "">("");
  const [editFieldOfStudy, setEditFieldOfStudy] = useState("");
  const [editDegreeLevelFr, setEditDegreeLevelFr] = useState("");
  const [editFieldOfStudyFr, setEditFieldOfStudyFr] = useState("");
  const [editDegreeLevelEs, setEditDegreeLevelEs] = useState("");
  const [editFieldOfStudyEs, setEditFieldOfStudyEs] = useState("");
  const [editCurriculum, setEditCurriculum] = useState("");
  const [editAdmissionRequirements, setEditAdmissionRequirements] = useState("");
  const [editCareerOpportunities, setEditCareerOpportunities] = useState("");
  const [editCourseIds, setEditCourseIds] = useState<string[]>([]);
  const [editCourseSearch, setEditCourseSearch] = useState("");
  const [editPending, setEditPending] = useState(false);

  const [confirmDeleteProgram, setConfirmDeleteProgram] = useState<{ id: string; label: string } | null>(null);

  const filteredCreateCourses = useMemo(() => {
    const query = createCourseSearch.trim().toLowerCase();
    if (!query) return [];
    return courses.filter((course) => {
      const code = (course.code ?? "").toLowerCase();
      const title = course.title.toLowerCase();
      const titleFr = (course.titleFr ?? "").toLowerCase();
      const titleEs = (course.titleEs ?? "").toLowerCase();
      return code.includes(query) || title.includes(query) || titleFr.includes(query) || titleEs.includes(query);
    });
  }, [createCourseSearch, courses]);

  const filteredEditCourses = useMemo(() => {
    const query = editCourseSearch.trim().toLowerCase();
    if (!query) return [];
    return courses.filter((course) => {
      const code = (course.code ?? "").toLowerCase();
      const title = course.title.toLowerCase();
      const titleFr = (course.titleFr ?? "").toLowerCase();
      const titleEs = (course.titleEs ?? "").toLowerCase();
      return code.includes(query) || title.includes(query) || titleFr.includes(query) || titleEs.includes(query);
    });
  }, [editCourseSearch, courses]);

  const selectedCreateCourses = useMemo(
    () => createCourseIds.map((id) => courses.find((course) => course.id === id)).filter(Boolean) as CourseOption[],
    [createCourseIds, courses]
  );

  const selectedEditCourses = useMemo(
    () => editCourseIds.map((id) => courses.find((course) => course.id === id)).filter(Boolean) as CourseOption[],
    [editCourseIds, courses]
  );

  const totalAssociations = useMemo(() => programs.reduce((sum, item) => sum + item.courseCount, 0), [programs]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/programs", { method: "GET" });
      const raw = await response.text();
      const result: { programs?: ProgramItem[]; courses?: CourseOption[]; error?: string } = raw
        ? (JSON.parse(raw) as { programs?: ProgramItem[]; courses?: CourseOption[]; error?: string })
        : {};

      if (!response.ok) {
        setError(result.error ?? t("error.loadPrograms"));
        return;
      }

      setPrograms(result.programs ?? []);
      setCourses(result.courses ?? []);
    } catch {
      setError(t("error.loadPrograms"));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!editProgramId) return;
    const selected = programs.find((item) => item.id === editProgramId);
    if (!selected) return;
    setEditSourceLanguage(parseProgramLanguage(selected.sourceLanguage));
    setEditLocalizations(getProgramLocalizationDrafts(selected));
    setEditVisibility(selected.visibility);
    setEditOverview(selected.programDetails?.overview ?? "");
    setEditTuitionAndFees(selected.programDetails?.tuitionAndFees ?? "");
    setEditProgramType(coerceProgramTypeValue(selected.programType));
    setEditProgramTypeFr(selected.programTypeFr ?? "");
    setEditProgramTypeEs(selected.programTypeEs ?? "");
    setEditProgramDuration(selected.programDuration ?? "");
    setEditProgramDurationFr(selected.programDurationFr ?? "");
    setEditProgramDurationEs(selected.programDurationEs ?? "");
    setEditDegreeLevel(coerceDegreeLevelValue(selected.degreeLevel));
    setEditFieldOfStudy(selected.fieldOfStudy ?? "");
    setEditDegreeLevelFr(selected.degreeLevelFr ?? "");
    setEditFieldOfStudyFr(selected.fieldOfStudyFr ?? "");
    setEditDegreeLevelEs(selected.degreeLevelEs ?? "");
    setEditFieldOfStudyEs(selected.fieldOfStudyEs ?? "");
    setEditCurriculum(toMultilineValue(selected.programDetails?.curriculum));
    setEditAdmissionRequirements(toMultilineValue(selected.programDetails?.admissionRequirements));
    setEditCareerOpportunities(toMultilineValue(selected.programDetails?.careerOpportunities));
    setEditCourseIds(selected.courses.map((c) => c.id));
    setEditCourseSearch("");
  }, [programs, editProgramId]);

  const editContentPreview = useMemo(() => {
    const localization = editLocalizations[editSourceLanguage];
    return {
      curriculum: toListFromMultiline(localization.curriculum ?? "").length,
      admissionRequirements: toListFromMultiline(localization.admissionRequirements ?? "").length,
      careerOpportunities: toListFromMultiline(localization.careerOpportunities ?? "").length,
    };
  }, [editLocalizations, editSourceLanguage]);

  const createContentPreview = useMemo(() => {
    const localization = createLocalizations[createSourceLanguage];
    return {
      curriculum: toListFromMultiline(localization.curriculum ?? "").length,
      admissionRequirements: toListFromMultiline(localization.admissionRequirements ?? "").length,
      careerOpportunities: toListFromMultiline(localization.careerOpportunities ?? "").length,
    };
  }, [createLocalizations, createSourceLanguage]);

  const languageLabel = (value: Language) =>
    value === "fr" ? t("french") : value === "es" ? t("spanish") : t("english");
  const getCourseTitle = (course: CourseOption, targetLanguage: Language) =>
    targetLanguage === "fr" && course.titleFr
      ? course.titleFr
      : targetLanguage === "es" && course.titleEs
        ? course.titleEs
        : course.title;

  const updateLocalization = (
    targetLanguage: Language,
    field:
      | "title"
      | "description"
      | "overview"
      | "curriculum"
      | "admissionRequirements"
      | "careerOpportunities",
    value: string,
    isEditing: boolean
  ) => {
    if (isEditing) {
      setEditLocalizations((prev) => ({
        ...prev,
        [targetLanguage]: {
          ...prev[targetLanguage],
          [field]: value,
        },
      }));
      return;
    }

    setCreateLocalizations((prev) => ({
      ...prev,
      [targetLanguage]: {
        ...prev[targetLanguage],
        [field]: value,
      },
    }));
  };

  const renderLocalizationFields = (
    draftSourceLanguage: Language,
    draftLocalizations: Record<Language, ProgramLocalization>,
    isEditing: boolean
  ) => (
    <div className="grid gap-4">
      <label className="grid gap-1.5 md:max-w-xs">
        <span className="brand-label">{t("announcement.sourceLanguage")}</span>
        <select
          className="brand-input"
          value={draftSourceLanguage}
          onChange={(event) => {
            const value = parseProgramLanguage(event.currentTarget.value);
            if (isEditing) {
              setEditSourceLanguage(value);
            } else {
              setCreateSourceLanguage(value);
            }
          }}
        >
          {supportedLanguages.map((entryLanguage) => (
            <option key={entryLanguage} value={entryLanguage}>
              {languageLabel(entryLanguage)}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-4 xl:grid-cols-2">
        {supportedLanguages.map((entryLanguage) => {
          const isPrimary = entryLanguage === draftSourceLanguage;
          const fields = draftLocalizations[entryLanguage];
          return (
            <fieldset key={entryLanguage} className="grid gap-3 rounded-2xl border border-[#c6ddfa] bg-[#f8fbff] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <legend className="text-sm font-semibold text-[#0b3e81]">
                  {t("announcement.languageVersion", { language: languageLabel(entryLanguage) })}
                </legend>
                {isPrimary ? (
                  <span className="rounded-full border border-[#b8d3f6] bg-white px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#1f518f]">
                    {t("announcement.primaryLanguage")}
                  </span>
                ) : null}
              </div>

              <label className="grid gap-1.5">
                <span className="brand-label">{t("label.title")}</span>
                <input
                  className="brand-input"
                  value={fields.title}
                  onChange={(event) => updateLocalization(entryLanguage, "title", event.currentTarget.value, isEditing)}
                  required={isPrimary}
                />
              </label>

              <label className="grid gap-1.5">
                <span className="brand-label">{t("label.descriptionOptional")}</span>
                <textarea
                  className="brand-input min-h-[90px]"
                  value={fields.description ?? ""}
                  onChange={(event) =>
                    updateLocalization(entryLanguage, "description", event.currentTarget.value, isEditing)
                  }
                />
              </label>

              <label className="grid gap-1.5">
                <span className="brand-label">{t("program.overview") || "Program Overview"}</span>
                <textarea
                  className="brand-input min-h-[90px]"
                  value={fields.overview ?? ""}
                  onChange={(event) => updateLocalization(entryLanguage, "overview", event.currentTarget.value, isEditing)}
                  placeholder="Short summary shown in Program Overview section."
                />
              </label>

              <label className="grid gap-1.5">
                <span className="brand-label">{t("program.curriculum") || "Curriculum (one per line)"}</span>
                <textarea
                  className="brand-input min-h-[90px]"
                  value={fields.curriculum ?? ""}
                  onChange={(event) => updateLocalization(entryLanguage, "curriculum", event.currentTarget.value, isEditing)}
                  placeholder="Introduction to Business"
                />
              </label>

              <label className="grid gap-1.5">
                <span className="brand-label">{t("program.admissionRequirements") || "Admission Requirements (one per line)"}</span>
                <textarea
                  className="brand-input min-h-[90px]"
                  value={fields.admissionRequirements ?? ""}
                  onChange={(event) =>
                    updateLocalization(entryLanguage, "admissionRequirements", event.currentTarget.value, isEditing)
                  }
                  placeholder="High school diploma or equivalent"
                />
              </label>

              <label className="grid gap-1.5">
                <span className="brand-label">{t("program.careerOpportunities") || "Career Opportunities (one per line)"}</span>
                <textarea
                  className="brand-input min-h-[90px]"
                  value={fields.careerOpportunities ?? ""}
                  onChange={(event) =>
                    updateLocalization(entryLanguage, "careerOpportunities", event.currentTarget.value, isEditing)
                  }
                  placeholder="Business Manager"
                />
              </label>
            </fieldset>
          );
        })}
      </div>
    </div>
  );

  const onCreateProgram = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreatePending(true);
    setError("");
    const primaryLocalization = createLocalizations[createSourceLanguage];
    // Validation: require primary title, degree level, field of study, overview and lists
    const createCurriculumList = toListFromMultiline(primaryLocalization.curriculum ?? "");
    const createAdmissionList = toListFromMultiline(primaryLocalization.admissionRequirements ?? "");
    const createCareerList = toListFromMultiline(primaryLocalization.careerOpportunities ?? "");
    if (
      !primaryLocalization.title?.trim() ||
      !createProgramType ||
      !createProgramTypeFr.trim() ||
      !createProgramDuration.trim() ||
      !createProgramDurationFr.trim() ||
      !createDegreeLevel ||
      !createDegreeLevelFr.trim() ||
      !createFieldOfStudy.trim() ||
      !createFieldOfStudyFr.trim() ||
      !(primaryLocalization.overview?.trim()) ||
      !createCurriculumList.length ||
      !createAdmissionList.length ||
      !createCareerList.length
    ) {
      setError(t("error.requiredFields") || "All fields are required.");
      setCreatePending(false);
      return;
    }
    try {
      const response = await fetch("/api/admin/programs", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          title: primaryLocalization.title.trim(),
          description: (primaryLocalization.description ?? "").trim() || null,
          sourceLanguage: createSourceLanguage,
          translations: createLocalizations,
          programType: createProgramType || null,
          programTypeFr: createProgramTypeFr.trim() || null,
          programTypeEs: createProgramTypeEs.trim() || null,
          programDuration: createProgramDuration.trim() || null,
          programDurationFr: createProgramDurationFr.trim() || null,
          programDurationEs: createProgramDurationEs.trim() || null,
          degreeLevel: createDegreeLevel || null,
          degreeLevelFr: createDegreeLevelFr.trim() || null,
          degreeLevelEs: createDegreeLevelEs.trim() || null,
          fieldOfStudy: createFieldOfStudy.trim() || null,
          fieldOfStudyFr: createFieldOfStudyFr.trim() || null,
          fieldOfStudyEs: createFieldOfStudyEs.trim() || null,
          visibility: createVisibility,
          programDetails: {
            overview: primaryLocalization.overview?.trim() || null,
            tuitionAndFees: createTuitionAndFees.trim() || null,
            curriculum: toListFromMultiline(primaryLocalization.curriculum ?? ""),
            admissionRequirements: toListFromMultiline(primaryLocalization.admissionRequirements ?? ""),
            careerOpportunities: toListFromMultiline(primaryLocalization.careerOpportunities ?? ""),
          },
          courseIds: createCourseIds,
        }),
      });
      const raw = await response.text();
      const result: { error?: string } = raw ? (JSON.parse(raw) as { error?: string }) : {};
      if (!response.ok) {
        setError(result.error ?? t("error.createProgram"));
        return;
      }
      setShowCreate(false);
      setCreateSourceLanguage(initialSourceLanguage);
      setCreateLocalizations(createEmptyProgramLocalizationDrafts());
      setCreateVisibility("DRAFT");
      setCreateOverview("");
      setCreateTuitionAndFees("");
      setCreateCurriculum("");
      setCreateAdmissionRequirements("");
              setCreateCareerOpportunities("");
              setCreateCourseIds([]);
              setCreateCourseSearch("");
              setCreateProgramType("");
              setCreateProgramTypeFr("");
              setCreateProgramTypeEs("");
              setCreateProgramDuration("");
              setCreateProgramDurationFr("");
              setCreateProgramDurationEs("");
              setCreateDegreeLevel("");
              setCreateFieldOfStudy("");
              setCreateDegreeLevelFr("");
              setCreateDegreeLevelEs("");
      setCreateFieldOfStudyFr("");
      setCreateFieldOfStudyEs("");
      await loadData();
    } catch {
      setError(t("error.createProgram"));
    } finally {
      setCreatePending(false);
    }
  };

  const onUpdateProgram = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editProgramId) return;
    setEditPending(true);
    setError("");
    const primaryLocalization = editLocalizations[editSourceLanguage];
    // Validation: require primary title, degree level, field of study, overview and lists
    const editCurriculumList = toListFromMultiline(primaryLocalization.curriculum ?? "");
    const editAdmissionList = toListFromMultiline(primaryLocalization.admissionRequirements ?? "");
    const editCareerList = toListFromMultiline(primaryLocalization.careerOpportunities ?? "");
    if (
      !primaryLocalization.title?.trim() ||
      !editProgramType ||
      !editProgramTypeFr.trim() ||
      !editProgramDuration.trim() ||
      !editProgramDurationFr.trim() ||
      !editDegreeLevel ||
      !editDegreeLevelFr.trim() ||
      !editFieldOfStudy.trim() ||
      !editFieldOfStudyFr.trim() ||
      !(primaryLocalization.overview?.trim()) ||
      !editCurriculumList.length ||
      !editAdmissionList.length ||
      !editCareerList.length
    ) {
      setError(t("error.requiredFields") || "All fields are required.");
      setEditPending(false);
      return;
    }
    try {
      const response = await fetch("/api/admin/programs", {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          programId: editProgramId,
          title: primaryLocalization.title.trim(),
          description: (primaryLocalization.description ?? "").trim() || null,
          sourceLanguage: editSourceLanguage,
          translations: editLocalizations,
          programType: editProgramType || null,
          programTypeFr: editProgramTypeFr.trim() || null,
          programTypeEs: editProgramTypeEs.trim() || null,
          programDuration: editProgramDuration.trim() || null,
          programDurationFr: editProgramDurationFr.trim() || null,
          programDurationEs: editProgramDurationEs.trim() || null,
          degreeLevel: editDegreeLevel || null,
          degreeLevelFr: editDegreeLevelFr.trim() || null,
          degreeLevelEs: editDegreeLevelEs.trim() || null,
          fieldOfStudy: editFieldOfStudy.trim() || null,
          fieldOfStudyFr: editFieldOfStudyFr.trim() || null,
          fieldOfStudyEs: editFieldOfStudyEs.trim() || null,
          visibility: editVisibility,
          programDetails: {
            overview: primaryLocalization.overview?.trim() || null,
            tuitionAndFees: editTuitionAndFees.trim() || null,
            curriculum: toListFromMultiline(primaryLocalization.curriculum ?? ""),
            admissionRequirements: toListFromMultiline(primaryLocalization.admissionRequirements ?? ""),
            careerOpportunities: toListFromMultiline(primaryLocalization.careerOpportunities ?? ""),
          },
          courseIds: editCourseIds,
        }),
      });
      const raw = await response.text();
      const result: { error?: string } = raw ? (JSON.parse(raw) as { error?: string }) : {};
      if (!response.ok) {
        setError(result.error ?? t("error.updateProgram"));
        return;
      }
      setEditProgramId("");
      await loadData();
    } catch {
      setError(t("error.updateProgram"));
    } finally {
      setEditPending(false);
    }
  };

  const onDeleteProgram = async (programId: string) => {
    setError("");
    try {
      const response = await fetch("/api/admin/programs", {
        method: "DELETE",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ programId }),
      });
      const raw = await response.text();
      const result: { error?: string } = raw ? (JSON.parse(raw) as { error?: string }) : {};
      if (!response.ok) {
        setError(result.error ?? t("error.deleteProgram"));
        return;
      }
      await loadData();
    } catch {
      setError(t("error.deleteProgram"));
    }
  };

  const toggleCreateCourse = (courseId: string) => {
    setCreateCourseIds((prev) => prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]);
  };

  const toggleEditCourse = (courseId: string) => {
    setEditCourseIds((prev) => prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]);
  };

  const selectAllEditCourses = () => {
    setEditCourseIds(courses.map((course) => course.id));
  };

  const clearEditCourses = () => {
    setEditCourseIds([]);
  };

  if (!canManage) {
    return <p className="brand-muted">{t("error.adminAccessRequired") || "Admin access required."}</p>;
  }

  const visibilityLabel = (value: ProgramItem["visibility"]) =>
    value === "DRAFT" ? t("visibility.draft") : t("visibility.published");

  return (
    <section className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        <article className="brand-card p-5">
          <p className="brand-section-title">{t("programs") || "Programs"}</p>
          <p className="mt-2 text-3xl font-black text-[#0b3e81]">{programs.length}</p>
        </article>
        <article className="brand-card p-5">
          <p className="brand-section-title">{t("table.courseCount") || "Total Courses"}</p>
          <p className="mt-2 text-3xl font-black text-[#0b3e81]">{totalAssociations}</p>
        </article>
      </div>
      <section className="brand-card overflow-x-auto p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="brand-section-title">{t("program.list") || "Program List"}</p>
          <button
            className="btn-brand-primary px-4 py-2 text-sm font-semibold"
            onClick={() => {
              setCreateCourseSearch("");
              setCreateSourceLanguage(initialSourceLanguage);
              setCreateLocalizations(createEmptyProgramLocalizationDrafts());
              setCreateVisibility("DRAFT");
              setCreateOverview("");
              setCreateTuitionAndFees("");
              setCreateCurriculum("");
              setCreateAdmissionRequirements("");
              setCreateCareerOpportunities("");
              setCreateCourseIds([]);
              setCreateProgramType("");
              setCreateProgramDuration("");
              setCreateProgramDurationFr("");
              setCreateDegreeLevel("");
              setCreateFieldOfStudy("");
              setCreateDegreeLevelFr("");
              setCreateFieldOfStudyFr("");
              setShowCreate(true);
            }}
          >
            {t("action.createProgram") || "Create Program"}
          </button>
        </div>

        <ToastMessage type="error" message={error} />
        {isLoading ? (
          <div className="mt-3">
            <LoadingIndicator label={t("loading.programs") || "Loading programs..."} />
          </div>
        ) : null}

        {programs.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#d2e4fb] text-[#285f9f]">
                  <th className="px-3 py-2 font-semibold">{t("table.code") || "Code"}</th>
                  <th className="px-3 py-2 font-semibold">{t("table.title") || "Title"}</th>
                  <th className="px-3 py-2 font-semibold">{t("table.description") || "Description"}</th>
                  <th className="px-3 py-2 font-semibold">{t("table.courseCount") || "Courses"}</th>
                  <th className="px-3 py-2 font-semibold">{t("table.visibility") || "Visibility"}</th>
                  <th className="px-3 py-2 font-semibold">{t("table.created") || "Created"}</th>
                  <th className="px-3 py-2 font-semibold">{t("table.actions") || "Actions"}</th>
                </tr>
              </thead>
              <tbody>
                {programs.map((program) => (
                  <Fragment key={program.id}>
                    <tr className="border-b border-[#e7f0fc] text-[#0d3f80]">
                      <td className="px-3 py-2 font-semibold">{program.code}</td>
                      <td className="px-3 py-2">
                        <p>{program.title}</p>
                        {program.programDetails?.tuitionAndFees ? (
                          <p className="mt-1 text-xs text-[#3768ac]">
                            {t("program.tuitionAndFeesLabel") || "Tuition & Fees"}: {program.programDetails.tuitionAndFees}
                          </p>
                        ) : null}
                        {program.programDetails ? (
                          <p className="mt-1 text-xs text-[#3768ac]">
                            {t("program.countsLabel") || "Program"}:{" "}
                            {t("program.countsValue", {
                              curriculum: program.programDetails.curriculum.length,
                              requirements: program.programDetails.admissionRequirements.length,
                              careers: program.programDetails.careerOpportunities.length,
                            }) ||
                              `${program.programDetails.curriculum.length} curriculum, ${program.programDetails.admissionRequirements.length} requirements, ${program.programDetails.careerOpportunities.length} careers`}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 max-w-md truncate">{program.description || '-'}</td>
                      <td className="px-3 py-2">
                        <div>
                          <span className="font-semibold">{program.courseCount}</span>
                          {program.courses.slice(0,3).map((c) => (
                            <div key={c.id} className="text-xs">{c.code} - {c.title}</div>
                          ))}
                          {program.courseCount > 3 ? (
                            <div className="text-xs text-gray-500">
                              {t("common.moreCount", { count: program.courseCount - 3 }) ||
                                `+${program.courseCount - 3} more`}
                            </div>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2">{visibilityLabel(program.visibility)}</td>
                      <td className="px-3 py-2 text-xs">{new Date(program.createdAt).toLocaleDateString()}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/dashboard/programs/${program.id}`}
                            className="rounded-md border border-[#9bbfed] px-2 py-1 text-xs font-semibold text-[#1f518f]"
                          >
                            {t("action.manageProgram") || "Manage Program"}
                          </Link>
                          <button
                            onClick={() => setConfirmDeleteProgram({ id: program.id, label: `${program.code} - ${program.title}` })}
                            className="rounded-md border border-red-300 px-2 py-1 text-xs font-semibold text-red-700"
                          >
                            {t("action.delete") || "Delete"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {!isLoading && !programs.length ? (
          <p className="brand-muted mt-3 text-sm">
            {t("empty.noPrograms") || "No programs yet."}
          </p>
        ) : null}
      </section>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#06254d]/40 p-4 md:p-8">
          <section className="brand-card w-full max-w-3xl p-5">
            <p className="brand-section-title">{t("program.createTitle") || "Create Program"}</p>
            <form className="mt-3 grid gap-4" onSubmit={onCreateProgram}>
              {renderLocalizationFields(createSourceLanguage, createLocalizations, false)}
            <p className="text-xs text-[#3a689f]">
              Preview counts: Curriculum {createContentPreview.curriculum}, Requirements {createContentPreview.admissionRequirements}, Careers {createContentPreview.careerOpportunities}
            </p>
            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.visibility") || "Visibility"}</span>
              <select 
                className="brand-input" 
                value={createVisibility} 
                onChange={(e) => setCreateVisibility(e.target.value as "DRAFT" | "PUBLISHED")}
              >
                <option value="DRAFT">{t("visibility.draft")}</option>
                <option value="PUBLISHED">{t("visibility.published")}</option>
              </select>
            </label>
            <label className="grid gap-1.5 md:max-w-sm">
              <span className="brand-label">{t("program.tuitionAndFeesLabel") || "Tuition & Fees"}</span>
              <input
                className="brand-input"
                value={createTuitionAndFees}
                onChange={(event) => setCreateTuitionAndFees(event.currentTarget.value)}
                maxLength={160}
                placeholder="$12,500 / year"
              />
            </label>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programType")} (${t("english")})`}</span>
                <select
                  className="brand-input"
                  value={createProgramType}
                  onChange={(e) => {
                    const value = e.currentTarget.value as ProgramTypeValue | "";
                    setCreateProgramType(value);
                    setCreateProgramTypeFr(value ? getProgramTypeFrLabel(value) : "");
                    setCreateProgramTypeEs(value ? getProgramTypeEsLabel(value) : "");
                  }}
                  required
                >
                  <option value="">{translate("en", "placeholder.selectProgramType")}</option>
                  <option value="ONLINE">{translate("en", "programType.online")}</option>
                  <option value="ON_CAMPUS">{translate("en", "programType.onCampus")}</option>
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programType")} (${t("french")})`}</span>
                <select
                  className="brand-input"
                  value={createProgramTypeFr}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setCreateProgramTypeFr(value);
                    const derived = coerceProgramTypeValueFromFr(value);
                    if (derived) setCreateProgramType(derived);
                  }}
                  required
                >
                  <option value="">{translate("fr", "placeholder.selectProgramType")}</option>
                  <option value={translate("fr", "programType.online")}>{translate("fr", "programType.online")}</option>
                  <option value={translate("fr", "programType.onCampus")}>{translate("fr", "programType.onCampus")}</option>
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programType")} (${t("spanish")})`}</span>
                <select
                  className="brand-input"
                  value={createProgramTypeEs}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setCreateProgramTypeEs(value);
                    const derived = coerceProgramTypeValueFromEs(value);
                    if (derived) setCreateProgramType(derived);
                  }}
                >
                  <option value="">{translate("es", "placeholder.selectProgramType")}</option>
                  <option value={translate("es", "programType.online")}>{translate("es", "programType.online")}</option>
                  <option value={translate("es", "programType.onCampus")}>{translate("es", "programType.onCampus")}</option>
                </select>
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programDuration")} (${t("english")})`}</span>
                <input
                  className="brand-input"
                  value={createProgramDuration}
                  onChange={(e) => setCreateProgramDuration(e.currentTarget.value)}
                  placeholder={translate("en", "placeholder.programDurationExample")}
                  maxLength={60}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programDuration")} (${t("french")})`}</span>
                <input
                  className="brand-input"
                  value={createProgramDurationFr}
                  onChange={(e) => setCreateProgramDurationFr(e.currentTarget.value)}
                  placeholder={translate("fr", "placeholder.programDurationExample")}
                  maxLength={60}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programDuration")} (${t("spanish")})`}</span>
                <input
                  className="brand-input"
                  value={createProgramDurationEs}
                  onChange={(e) => setCreateProgramDurationEs(e.currentTarget.value)}
                  placeholder={translate("es", "placeholder.programDurationExample")}
                  maxLength={60}
                />
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programDuration")} (${t("english")})`}</span>
                <input
                  className="brand-input"
                  value={editProgramDuration}
                  onChange={(e) => setEditProgramDuration(e.currentTarget.value)}
                  placeholder={translate("en", "placeholder.programDurationExample")}
                  maxLength={60}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programDuration")} (${t("french")})`}</span>
                <input
                  className="brand-input"
                  value={editProgramDurationFr}
                  onChange={(e) => setEditProgramDurationFr(e.currentTarget.value)}
                  placeholder={translate("fr", "placeholder.programDurationExample")}
                  maxLength={60}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programDuration")} (${t("spanish")})`}</span>
                <input
                  className="brand-input"
                  value={editProgramDurationEs}
                  onChange={(e) => setEditProgramDurationEs(e.currentTarget.value)}
                  placeholder={translate("es", "placeholder.programDurationExample")}
                  maxLength={60}
                />
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.degreeLevel")} (${t("english")})`}</span>
                <select
                  className="brand-input"
                  value={createDegreeLevel}
                  onChange={(e) => setCreateDegreeLevel(e.currentTarget.value as DegreeLevelValue | "")}
                  required
                >
                  <option value="">Select degree level</option>
                  {DEGREE_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.degreeLevel")} (${t("french")})`}</span>
                <select
                  className="brand-input"
                  value={createDegreeLevelFr}
                  onChange={(e) => setCreateDegreeLevelFr(e.currentTarget.value)}
                  required
                >
                  <option value="">Sélectionner le niveau d&apos;études</option>
                  {getDegreeLevelFrOptions(createDegreeLevelFr).map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.degreeLevel")} (${t("spanish")})`}</span>
                <input
                  className="brand-input"
                  value={createDegreeLevelEs}
                  onChange={(e) => setCreateDegreeLevelEs(e.currentTarget.value)}
                  maxLength={120}
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.fieldOfStudy")} (${t("english")})`}</span>
                <input
                  className="brand-input"
                  value={createFieldOfStudy}
                  onChange={(e) => setCreateFieldOfStudy(e.currentTarget.value)}
                  maxLength={120}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.fieldOfStudy")} (${t("french")})`}</span>
                <input
                  className="brand-input"
                  value={createFieldOfStudyFr}
                  onChange={(e) => setCreateFieldOfStudyFr(e.currentTarget.value)}
                  maxLength={120}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.fieldOfStudy")} (${t("spanish")})`}</span>
                <input
                  className="brand-input"
                  value={createFieldOfStudyEs}
                  onChange={(e) => setCreateFieldOfStudyEs(e.currentTarget.value)}
                  maxLength={120}
                />
              </label>
            </div>
            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.selectCourses") || "Select Courses"}</span>
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-2 text-xs">
                  {selectedCreateCourses.map((course) => (
                    <span key={course.id} className="inline-flex items-center gap-2 rounded-full border border-[#9bbfed] bg-[#eff6ff] px-3 py-1 font-semibold text-[#0b3e81]">
                      {course.code} - {getCourseTitle(course, createSourceLanguage)}
                      <button
                        type="button"
                        className="text-[#1f518f] hover:text-[#0b3e81]"
                        onClick={() => toggleCreateCourse(course.id)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="relative">
                  <input
                    className="brand-input"
                    placeholder={t("placeholder.courseSearch") || "Search courses by code or title"}
                    value={createCourseSearch}
                    onChange={(e) => setCreateCourseSearch(e.target.value)}
                  />
                  {createCourseSearch.trim() && (
                    <div className="absolute z-10 mt-2 w-full max-h-48 overflow-y-auto rounded-md border border-[#c6ddfa] bg-white p-2 shadow-lg">
                      {filteredCreateCourses.filter((c) => !createCourseIds.includes(c.id)).map((course) => (
                        <button
                          key={course.id}
                          type="button"
                          className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-sm hover:bg-[#eff6ff]"
                          onClick={() => {
                            toggleCreateCourse(course.id);
                            setCreateCourseSearch("");
                          }}
                        >
                          <span className="truncate">{course.code} - {getCourseTitle(course, createSourceLanguage)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </label>
            <div className="flex items-center gap-2">
                <button 
                  className="btn-brand-primary w-fit px-4 py-2 text-sm font-semibold disabled:opacity-60" 
                  disabled={createPending}
                >
                  {createPending ? t("status.creating") : t("action.createProgram")}
                </button>
                <button
                  type="button"
                  className="rounded-md border border-[#9bbfed] px-4 py-2 text-sm font-semibold text-[#1f518f]"
                  onClick={() => setShowCreate(false)}
                >
                  {t("cancel") || "Cancel"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {editProgramId && (
        <section className="brand-card p-5">
          <p className="brand-section-title">{t("program.editTitle") || "Manage Program"}</p>
          <form className="mt-3 grid gap-4" onSubmit={onUpdateProgram}>
            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.programCode") || "Code"}</span>
              <input className="brand-input" value={programs.find((p) => p.id === editProgramId)?.code ?? ""} disabled />
            </label>
            {renderLocalizationFields(editSourceLanguage, editLocalizations, true)}
            <p className="text-xs text-[#3a689f]">
              Preview counts: Curriculum {editContentPreview.curriculum}, Requirements {editContentPreview.admissionRequirements}, Careers {editContentPreview.careerOpportunities}
            </p>
            <label className="grid gap-1.5 md:max-w-sm">
              <span className="brand-label">{t("program.tuitionAndFeesLabel") || "Tuition & Fees"}</span>
              <input
                className="brand-input"
                value={editTuitionAndFees}
                onChange={(event) => setEditTuitionAndFees(event.currentTarget.value)}
                maxLength={160}
                placeholder="$12,500 / year"
              />
            </label>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programType")} (${t("english")})`}</span>
                <select
                  className="brand-input"
                  value={editProgramType}
                  onChange={(e) => {
                    const value = e.currentTarget.value as ProgramTypeValue | "";
                    setEditProgramType(value);
                    setEditProgramTypeFr(value ? getProgramTypeFrLabel(value) : "");
                    setEditProgramTypeEs(value ? getProgramTypeEsLabel(value) : "");
                  }}
                  required
                >
                  <option value="">{translate("en", "placeholder.selectProgramType")}</option>
                  <option value="ONLINE">{translate("en", "programType.online")}</option>
                  <option value="ON_CAMPUS">{translate("en", "programType.onCampus")}</option>
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programType")} (${t("french")})`}</span>
                <select
                  className="brand-input"
                  value={editProgramTypeFr}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setEditProgramTypeFr(value);
                    const derived = coerceProgramTypeValueFromFr(value);
                    if (derived) setEditProgramType(derived);
                  }}
                  required
                >
                  <option value="">{translate("fr", "placeholder.selectProgramType")}</option>
                  <option value={translate("fr", "programType.online")}>{translate("fr", "programType.online")}</option>
                  <option value={translate("fr", "programType.onCampus")}>{translate("fr", "programType.onCampus")}</option>
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.programType")} (${t("spanish")})`}</span>
                <select
                  className="brand-input"
                  value={editProgramTypeEs}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setEditProgramTypeEs(value);
                    const derived = coerceProgramTypeValueFromEs(value);
                    if (derived) setEditProgramType(derived);
                  }}
                >
                  <option value="">{translate("es", "placeholder.selectProgramType")}</option>
                  <option value={translate("es", "programType.online")}>{translate("es", "programType.online")}</option>
                  <option value={translate("es", "programType.onCampus")}>{translate("es", "programType.onCampus")}</option>
                </select>
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.degreeLevel")} (${t("english")})`}</span>
                <select
                  className="brand-input"
                  value={editDegreeLevel}
                  onChange={(e) => setEditDegreeLevel(e.currentTarget.value as DegreeLevelValue | "")}
                  required
                >
                  <option value="">Select degree level</option>
                  {DEGREE_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.degreeLevel")} (${t("french")})`}</span>
                <select
                  className="brand-input"
                  value={editDegreeLevelFr}
                  onChange={(e) => setEditDegreeLevelFr(e.currentTarget.value)}
                  required
                >
                  <option value="">Sélectionner le niveau d&apos;études</option>
                  {getDegreeLevelFrOptions(editDegreeLevelFr).map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.degreeLevel")} (${t("spanish")})`}</span>
                <input
                  className="brand-input"
                  value={editDegreeLevelEs}
                  onChange={(e) => setEditDegreeLevelEs(e.currentTarget.value)}
                  maxLength={120}
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.fieldOfStudy")} (${t("english")})`}</span>
                <input
                  className="brand-input"
                  value={editFieldOfStudy}
                  onChange={(e) => setEditFieldOfStudy(e.currentTarget.value)}
                  maxLength={120}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.fieldOfStudy")} (${t("french")})`}</span>
                <input
                  className="brand-input"
                  value={editFieldOfStudyFr}
                  onChange={(e) => setEditFieldOfStudyFr(e.currentTarget.value)}
                  maxLength={120}
                  required
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{`${t("label.fieldOfStudy")} (${t("spanish")})`}</span>
                <input
                  className="brand-input"
                  value={editFieldOfStudyEs}
                  onChange={(e) => setEditFieldOfStudyEs(e.currentTarget.value)}
                  maxLength={120}
                />
              </label>
            </div>
            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.visibility") || "Visibility"}</span>
              <select className="brand-input" value={editVisibility} onChange={(e) => setEditVisibility(e.target.value as "DRAFT" | "PUBLISHED")}>
                <option value="DRAFT">{t("visibility.draft")}</option>
                <option value="PUBLISHED">{t("visibility.published")}</option>
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.assignedCourses") || "Assigned Courses"}</span>
              <div className="flex flex-wrap items-center gap-2 text-xs mb-2">
                <button type="button" className="rounded-md border border-[#9bbfed] px-2 py-1 font-semibold text-[#1f518f]" onClick={selectAllEditCourses}>
                  Select All
                </button>
                <button type="button" className="rounded-md border border-[#c6ddfa] px-2 py-1 font-semibold text-[#1f518f]" onClick={clearEditCourses}>
                  Clear
                </button>
                <span className="text-[#3a689f]">Selected: {editCourseIds.length}</span>
              </div>
              <div className="grid gap-2">
                <div className="flex flex-wrap gap-2 text-xs">
                  {selectedEditCourses.map((course) => (
                    <span key={course.id} className="inline-flex items-center gap-2 rounded-full border border-[#9bbfed] bg-[#eff6ff] px-3 py-1 font-semibold text-[#0b3e81]">
                      {course.code} - {getCourseTitle(course, editSourceLanguage)}
                      <button type="button" className="text-[#1f518f] hover:text-[#0b3e81]" onClick={() => toggleEditCourse(course.id)}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="relative">
                  <input
                    className="brand-input"
                    placeholder={t("placeholder.courseSearch") || "Search courses..."}
                    value={editCourseSearch}
                    onChange={(e) => setEditCourseSearch(e.target.value)}
                  />
                  {editCourseSearch.trim() && (
                    <div className="absolute z-10 mt-2 w-full max-h-48 overflow-y-auto rounded-md border border-[#c6ddfa] bg-white p-2 shadow-lg">
                      {filteredEditCourses.filter((c) => !editCourseIds.includes(c.id)).map((course) => (
                        <button
                          key={course.id}
                          type="button"
                          className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-sm hover:bg-[#eff6ff]"
                          onClick={() => {
                            toggleEditCourse(course.id);
                            setEditCourseSearch("");
                          }}
                        >
                          <span className="truncate">{course.code} - {getCourseTitle(course, editSourceLanguage)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </label>
            <div className="flex items-center gap-2">
              <button className="btn-brand-primary w-fit px-4 py-2 text-sm font-semibold disabled:opacity-60" disabled={editPending}>
                {editPending ? "Saving..." : "Save Changes"}
              </button>
              <button type="button" className="rounded-md border border-[#9bbfed] px-4 py-2 text-sm font-semibold text-[#1f518f]" onClick={() => setEditProgramId("")}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <ConfirmModal
        open={!!confirmDeleteProgram}
        title={t("program.deleteTitle") || "Delete Program"}
        message={confirmDeleteProgram ? t("program.deleteMessage", { title: confirmDeleteProgram.label }) : ""}
        confirmLabel={t("action.delete") || "Delete"}
        destructive
        onCancel={() => setConfirmDeleteProgram(null)}
        onConfirm={() => {
          const target = confirmDeleteProgram;
          setConfirmDeleteProgram(null);
          if (target) onDeleteProgram(target.id);
        }}
      />
    </section>
  );
}
