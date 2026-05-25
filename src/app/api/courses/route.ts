import { Prisma, Role, UserStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import {
  COURSE_VISIBILITY_DRAFT,
  COURSE_VISIBILITY_PUBLISHED,
  type CourseVisibilityValue,
  COURSE_DESCRIPTION_MAX_LENGTH,
  generateCourseCodeCandidate,
  isTeacherRole,
  normalizeDescription,
  parseCourseDateInput,
  parseCourseVisibility,
  validateCourseDuration,
  validateCourseTitle,
} from "@/lib/courses";
import { PermissionError, requireAuthenticatedUser, isSuperAdminRole } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

type CreateBody = {
  title?: string;
  titleFr?: string;
  titleEs?: string | null;
  description?: string | null;
  descriptionFr?: string | null;
  descriptionEs?: string | null;
  programDetails?: unknown;
  startDate?: string;
  endDate?: string;
  visibility?: CourseVisibilityValue;
  teacherId?: string | null;
  studentIds?: string[];
  departmentHeadIds?: string[];
};

type UpdateBody = {
  courseId?: string;
  title?: string;
  titleFr?: string;
  titleEs?: string | null;
  description?: string | null;
  descriptionFr?: string | null;
  descriptionEs?: string | null;
  programDetails?: unknown;
  startDate?: string;
  endDate?: string;
  visibility?: CourseVisibilityValue;
  teacherId?: string | null;
  studentIds?: string[];
  departmentHeadIds?: string[];
};

type DeleteBody = {
  courseId?: string;
};

type EnrollmentRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
type CourseProgramDetails = {
  overview: string | null;
  tuitionAndFees: string | null;
  curriculum: string[];
  admissionRequirements: string[];
  careerOpportunities: string[];
};
const COURSE_FIELD_OF_STUDY_MAX_LENGTH = 120;
const COURSE_PROGRAM_OVERVIEW_MAX_LENGTH = 3000;
const COURSE_PROGRAM_TUITION_MAX_LENGTH = 160;
const COURSE_PROGRAM_LIST_ITEM_MAX_LENGTH = 160;
const COURSE_PROGRAM_LIST_MAX_ITEMS = 50;
const COURSE_SCHEMA_MISMATCH_MESSAGE =
  "Course schema/client mismatch detected. Run latest Prisma migrations, run `npx prisma generate`, then restart your Next.js server.";

const ALLOWED_DEGREE_LEVELS = [
  "Bachelor’s Degree",
  "Master’s Degree",
  "Higher National Diploma (HND)",
  "Vocational",
] as const;
type DegreeLevelValue = (typeof ALLOWED_DEGREE_LEVELS)[number];

function isDegreeLevelValue(value: string): value is DegreeLevelValue {
  return (ALLOWED_DEGREE_LEVELS as readonly string[]).includes(value);
}

function prismaClientSupportsCourseProgramContent() {
  const scalarFieldEnum = (
    Prisma as unknown as { CourseScalarFieldEnum?: Record<string, string> }
  ).CourseScalarFieldEnum;
  if (!scalarFieldEnum) return false;
  return Object.values(scalarFieldEnum).includes("programContent");
}

function normalizeProgramText(input: unknown, maxLength: number) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value) return null;
  return value.slice(0, maxLength);
}

function normalizeProgramList(input: unknown) {
  if (!Array.isArray(input)) return [] as string[];
  const normalized = input
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, COURSE_PROGRAM_LIST_MAX_ITEMS)
    .map((item) => item.slice(0, COURSE_PROGRAM_LIST_ITEM_MAX_LENGTH));
  return Array.from(new Set(normalized));
}

function normalizeCourseProgramDetailsInput(input: unknown): { ok: true; value: CourseProgramDetails | null } | { ok: false } {
  if (input === undefined || input === null) {
    return { ok: true, value: null };
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false };
  }

  const value = input as Record<string, unknown>;
  const details: CourseProgramDetails = {
    overview: normalizeProgramText(value.overview, COURSE_PROGRAM_OVERVIEW_MAX_LENGTH),
    tuitionAndFees: normalizeProgramText(value.tuitionAndFees, COURSE_PROGRAM_TUITION_MAX_LENGTH),
    curriculum: normalizeProgramList(value.curriculum),
    admissionRequirements: normalizeProgramList(value.admissionRequirements),
    careerOpportunities: normalizeProgramList(value.careerOpportunities),
  };

  if (
    !details.overview &&
    !details.tuitionAndFees &&
    !details.curriculum.length &&
    !details.admissionRequirements.length &&
    !details.careerOpportunities.length
  ) {
    return { ok: true, value: null };
  }

  return { ok: true, value: details };
}

function parseCourseProgramContent(raw: string | null | undefined): CourseProgramDetails | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const normalized = normalizeCourseProgramDetailsInput(parsed);
    if (!normalized.ok) return null;
    return normalized.value;
  } catch {
    return null;
  }
}

function serializeCourseProgramContent(details: CourseProgramDetails | null) {
  return details ? JSON.stringify(details) : null;
}

function isCourseSchemaCompatibilityError(error: unknown) {
  if (error && typeof error === "object" && "code" in error && error.code === "P2022") {
    return true;
  }
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("Unknown field `visibility`") ||
    error.message.includes("Unknown argument `visibility`") ||
    error.message.includes("Unknown field `startDate`") ||
    error.message.includes("Unknown argument `startDate`") ||
    error.message.includes("Unknown field `endDate`") ||
    error.message.includes("Unknown argument `endDate`") ||
    error.message.includes("Unknown field `programContent`") ||
    error.message.includes("Unknown argument `programContent`") ||
    error.message.includes("column \"visibility\" does not exist") ||
    error.message.includes("column \"startDate\" does not exist") ||
    error.message.includes("column \"endDate\" does not exist") ||
    error.message.includes("column \"programContent\" does not exist") ||
    error.message.includes("does not exist in the current database") ||
    (error.message.includes("CourseVisibility") && error.message.includes("Invalid value for argument"))
  );
}

async function ensureCourseMetadataSchema() {
  await prisma.$executeRawUnsafe(`
ALTER TABLE "Course"
ADD COLUMN IF NOT EXISTS "programContent" TEXT;

ALTER TABLE "Course"
ADD COLUMN IF NOT EXISTS "titleFr" TEXT;

ALTER TABLE "Course"
ADD COLUMN IF NOT EXISTS "descriptionFr" TEXT;

ALTER TABLE "Course"
ADD COLUMN IF NOT EXISTS "titleEs" TEXT;

ALTER TABLE "Course"
ADD COLUMN IF NOT EXISTS "descriptionEs" TEXT;
  `);
}

async function doesCourseColumnExist(columnName: "programContent" | "titleFr" | "descriptionFr" | "titleEs" | "descriptionEs") {
  try {
    const rows = await prisma.$queryRaw<Array<{ exists: boolean }>>`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'Course'
          AND column_name = ${columnName}
      ) AS "exists"
    `;
    return Boolean(rows[0]?.exists);
  } catch {
    return false;
  }
}

async function resolveCourseMetadataWriteSupport() {
  const clientSupportsProgramContent = prismaClientSupportsCourseProgramContent();
  if (!clientSupportsProgramContent) {
    return { canWriteProgramContentWithPrismaClient: false };
  }
  const hasProgramContentColumn = await doesCourseColumnExist("programContent");
  return { canWriteProgramContentWithPrismaClient: clientSupportsProgramContent && hasProgramContentColumn };
}

function getCourseAccessState(input: {
  visibility: CourseVisibilityValue;
  startDate: Date | null;
  endDate: Date | null;
}) {
  if (input.visibility === COURSE_VISIBILITY_DRAFT) return "DRAFT";
  if (!input.startDate || !input.endDate) return "SCHEDULED";
  const now = new Date();
  if (now < input.startDate) return "LOCKED";
  if (now > input.endDate) return "READ_ONLY";
  return "ACTIVE";
}

async function ensureEnrollmentRequestSchema() {
  await prisma.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "EnrollmentRequest" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "EnrollmentRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EnrollmentRequest_course_student_pending_key"
  ON "EnrollmentRequest" ("courseId", "studentId", "status");
CREATE INDEX IF NOT EXISTS "EnrollmentRequest_status_created_idx"
  ON "EnrollmentRequest" ("status", "createdAt");
  `);
}

async function ensureEngagementDiscussionSchema() {
  await prisma.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "EngagementDiscussion" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "moduleId" TEXT,
  "title" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "openAt" TIMESTAMP(3),
  "closeAt" TIMESTAMP(3),
  "allowLate" BOOLEAN NOT NULL DEFAULT false,
  "isLocked" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngagementDiscussion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EngagementDiscussion_course_created_idx" ON "EngagementDiscussion"("courseId","createdAt");
  `);
}

async function ensureDepartmentHeadCourseSchema() {
  await prisma.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "DepartmentHeadCourseAssignment" (
  "id" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "departmentHeadId" TEXT NOT NULL,
  "assignedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DepartmentHeadCourseAssignment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DepartmentHeadCourseAssignment_course_head_key"
  ON "DepartmentHeadCourseAssignment"("courseId","departmentHeadId");
CREATE INDEX IF NOT EXISTS "DepartmentHeadCourseAssignment_head_idx"
  ON "DepartmentHeadCourseAssignment"("departmentHeadId","createdAt");
  `);
}

async function ensureTeacherIfProvided(teacherId: string | null) {
  if (!teacherId) return null;
  const teacher = await prisma.user.findUnique({
    where: { id: teacherId },
    select: { id: true, role: true, status: true },
  });

  if (!teacher || teacher.role !== Role.TEACHER || teacher.status !== UserStatus.ACTIVE) {
    return { ok: false as const, status: 400, error: "Selected teacher is not active or not found." };
  }

  return { ok: true as const, teacherId: teacher.id };
}

async function canManageCourse(courseId: string, user: { id: string; role: Role | string }) {
  let course:
    | {
        id: string;
        teacherId: string | null;
        startDate: Date | null;
        endDate: Date | null;
        visibility: CourseVisibilityValue;
        legacySchema: boolean;
      }
    | null = null;

  try {
    const result = await prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, teacherId: true, startDate: true, endDate: true, visibility: true },
    });
    course = result ? { ...result, legacySchema: false } : null;
  } catch (error) {
    if (!isCourseSchemaCompatibilityError(error)) throw error;
    const legacy = await prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, teacherId: true },
    });
    course = legacy
      ? {
          ...legacy,
          startDate: null,
          endDate: null,
          visibility: COURSE_VISIBILITY_PUBLISHED,
          legacySchema: true,
        }
      : null;
  }

  if (!course) {
    return { ok: false as const, status: 404, error: "Course not found." };
  }

  if (isSuperAdminRole(user.role)) {
    return { ok: true as const, course };
  }

  if (isTeacherRole(user.role) && course.teacherId === user.id) {
    return { ok: true as const, course };
  }

  return { ok: false as const, status: 403, error: "You can only manage your own courses." };
}

async function generateUniqueCourseCode(title: string) {
  for (let nonce = 1; nonce <= 9999; nonce += 1) {
    const code = generateCourseCodeCandidate(title, nonce);
    const existing = await prisma.course.findUnique({ where: { code }, select: { id: true } });
    if (!existing) return code;
  }
  throw new Error("Unable to generate a unique course code.");
}

async function validateStudentIds(studentIds: string[]) {
  const normalized = Array.from(
    new Set(studentIds.map((item) => item.trim()).filter(Boolean))
  );
  if (!normalized.length) {
    return { ok: true as const, ids: [] as string[] };
  }

  const matched = await prisma.user.findMany({
    where: { id: { in: normalized }, role: Role.STUDENT },
    select: { id: true },
  });

  if (matched.length !== normalized.length) {
    return { ok: false as const, status: 400, error: "One or more selected students are invalid or inactive." };
  }

  return { ok: true as const, ids: normalized };
}

async function validateDepartmentHeadIds(departmentHeadIds: string[]) {
  const normalized = Array.from(new Set(departmentHeadIds.map((item) => item.trim()).filter(Boolean)));
  if (!normalized.length) {
    return { ok: true as const, ids: [] as string[] };
  }

  const findActiveDepartmentHeadIds = async () =>
    prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "User"
      WHERE "id" IN (${Prisma.join(normalized)})
        AND "status" = CAST('ACTIVE' AS "UserStatus")
        AND "role"::text = 'DEPARTMENT_HEAD'
    `;

  let matched = await findActiveDepartmentHeadIds();

  if (matched.length !== normalized.length) {
    const acceptedInviteUsers = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT u."id"
      FROM "User" u
      JOIN "Invitation" i ON lower(i."email") = lower(u."email")
      WHERE u."id" IN (${Prisma.join(normalized)})
        AND u."status" = CAST('ACTIVE' AS "UserStatus")
        AND i."role"::text = 'DEPARTMENT_HEAD'
        AND i."acceptedAt" IS NOT NULL
    `;

    if (acceptedInviteUsers.length) {
      const acceptedIds = acceptedInviteUsers.map((row) => row.id);
      await prisma.$executeRaw`
        UPDATE "User"
        SET "role" = CAST('DEPARTMENT_HEAD' AS "Role"), "updatedAt" = NOW()
        WHERE "id" IN (${Prisma.join(acceptedIds)})
      `;
      matched = await findActiveDepartmentHeadIds();
    }
  }

  if (matched.length !== normalized.length) {
    if (process.env.NODE_ENV === "development") {
      console.warn("[courses] department head validation failed", {
        requestedIds: normalized,
        matchedIds: matched.map((row) => row.id),
      });
    }
    return {
      ok: false as const,
      status: 400,
      error: "One or more selected department heads are invalid or inactive.",
    };
  }

  return { ok: true as const, ids: normalized };
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const role = user.role;
    const scope = request.nextUrl.searchParams.get("scope")?.trim() ?? "";
    const enrolledOnly = scope === "enrolled";
    const isDepartmentHead = role === Role.DEPARTMENT_HEAD;

    await ensureCourseMetadataSchema().catch(() => {});

    if (isSuperAdminRole(role) || isDepartmentHead) {
      await ensureDepartmentHeadCourseSchema();
    }

    const departmentHeadAssignedCourseIds =
      isDepartmentHead
        ? await prisma.$queryRaw<Array<{ courseId: string }>>`
            SELECT "courseId"
            FROM "DepartmentHeadCourseAssignment"
            WHERE "departmentHeadId" = ${user.id}
          `
            .then((rows) => rows.map((row) => row.courseId))
            .catch(() => [])
        : [];

    const courseWhere: Prisma.CourseWhereInput = isSuperAdminRole(role)
      ? {}
      : isDepartmentHead
        ? { id: { in: departmentHeadAssignedCourseIds.length ? departmentHeadAssignedCourseIds : ["__none__"] } }
      : isTeacherRole(role)
        ? { teacherId: user.id }
        : enrolledOnly
          ? {
              visibility: COURSE_VISIBILITY_PUBLISHED,
              enrollments: { some: { studentId: user.id, status: "ACTIVE" } },
            }
          : {
              visibility: COURSE_VISIBILITY_PUBLISHED,
            };

    const enrollmentWhere: Prisma.EnrollmentWhereInput | undefined = isSuperAdminRole(role)
      ? undefined
      : isDepartmentHead
        ? { status: "ACTIVE" }
      : isTeacherRole(role)
        ? { status: "ACTIVE" }
        : { studentId: user.id };

    const teachers = isSuperAdminRole(role)
      ? await prisma.user.findMany({
          where: { role: Role.TEACHER },
          orderBy: [{ name: "asc" }, { email: "asc" }],
          select: { id: true, name: true, email: true, phone: true, status: true },
        })
      : [];

    const students = isSuperAdminRole(role)
      ? await prisma.user.findMany({
          where: { role: Role.STUDENT },
          orderBy: [{ name: "asc" }, { email: "asc" }],
          select: { id: true, name: true, email: true, phone: true, status: true, studentId: true },
        })
      : [];
    const departmentHeads = isSuperAdminRole(role)
      ? await prisma.user.findMany({
          where: { role: Role.DEPARTMENT_HEAD },
          orderBy: [{ name: "asc" }, { email: "asc" }],
          select: { id: true, name: true, email: true, phone: true, status: true },
        })
      : [];

    let courses: Array<{
      id: string;
      code: string;
      title: string;
      description: string | null;
      programContent: string | null;
      startDate: Date | null;
      endDate: Date | null;
      visibility: CourseVisibilityValue;
      createdAt: Date;
      teacher: { id: string; name: string | null; email: string; status: UserStatus } | null;
      assignments: Array<{ id: string }>;
      enrollments: Array<{
        id: string;
        studentId: string;
        status: "ACTIVE" | "DROPPED" | "COMPLETED";
        student: { id: string; name: string | null; email: string } | null;
      }>;
    }> = [];

    try {
      courses = await prisma.course.findMany({
        where: courseWhere,
        orderBy: [{ createdAt: "desc" }],
        include: {
          teacher: {
            select: { id: true, name: true, email: true, status: true },
          },
          assignments: { select: { id: true } },
          enrollments: {
            where: enrollmentWhere,
            select: {
              id: true,
              studentId: true,
              status: true,
              student: {
                select: { id: true, name: true, email: true },
              },
            },
          },
        },
      });
    } catch (error) {
      if (!isCourseSchemaCompatibilityError(error)) {
        throw error;
      }
      const legacyWhere: Prisma.CourseWhereInput = isSuperAdminRole(role)
        ? {}
        : isDepartmentHead
          ? { id: { in: departmentHeadAssignedCourseIds.length ? departmentHeadAssignedCourseIds : ["__none__"] } }
        : isTeacherRole(role)
          ? { teacherId: user.id }
          : enrolledOnly
            ? { enrollments: { some: { studentId: user.id, status: "ACTIVE" } } }
            : {};
      const legacyCourses = await prisma.course.findMany({
        where: legacyWhere,
        orderBy: [{ createdAt: "desc" }],
        include: {
          teacher: {
            select: { id: true, name: true, email: true, status: true },
          },
          assignments: { select: { id: true } },
          enrollments: {
            where: enrollmentWhere,
            select: {
              id: true,
              studentId: true,
              status: true,
              student: {
                select: { id: true, name: true, email: true },
              },
            },
          },
        },
      });
      courses = legacyCourses.map((course) => ({
        ...course,
        programContent: null,
        startDate: null,
        endDate: null,
        visibility: COURSE_VISIBILITY_PUBLISHED,
      }));
    }

    const requestStatusByCourseId = new Map<string, EnrollmentRequestStatus>();
    const progressByCourseId = new Map<string, number>();
    const departmentHeadsByCourseId = new Map<string, Array<{ id: string; name: string | null; email: string }>>();

    if (courses.length && (isSuperAdminRole(role) || isDepartmentHead)) {
      const courseIds = courses.map((course) => course.id);
      const rows = await prisma.$queryRaw<
        Array<{ courseId: string; departmentHeadId: string; name: string | null; email: string }>
      >`
        SELECT a."courseId", a."departmentHeadId", u."name", u."email"
        FROM "DepartmentHeadCourseAssignment" a
        JOIN "User" u ON u."id" = a."departmentHeadId"
        WHERE a."courseId" IN (${Prisma.join(courseIds)})
          AND u."status" = CAST('ACTIVE' AS "UserStatus")
          AND u."role"::text = 'DEPARTMENT_HEAD'
      `.catch(() => []);

      for (const row of rows) {
        const group = departmentHeadsByCourseId.get(row.courseId) ?? [];
        group.push({ id: row.departmentHeadId, name: row.name, email: row.email });
        departmentHeadsByCourseId.set(row.courseId, group);
      }
    }

    if (role === Role.STUDENT && courses.length) {
      await ensureEnrollmentRequestSchema();

      const courseIds = courses.map((course) => course.id);
      const requestRows = await prisma.$queryRaw<Array<{ courseId: string; status: string }>>`
        SELECT DISTINCT ON ("courseId") "courseId", "status"
        FROM "EnrollmentRequest"
        WHERE "studentId" = ${user.id} AND "courseId" IN (${Prisma.join(courseIds)})
        ORDER BY "courseId", "createdAt" DESC
      `;
      for (const row of requestRows) {
        if (row.status === "PENDING" || row.status === "APPROVED" || row.status === "REJECTED") {
          requestStatusByCourseId.set(row.courseId, row.status);
        }
      }

      if (enrolledOnly) {
        const totalRows = await prisma.$queryRaw<Array<{ courseId: string; count: bigint | number }>>`
          SELECT m."courseId", COUNT(l."id")::bigint AS count
          FROM "CourseModule" m
          JOIN "Lesson" l ON l."moduleId" = m."id"
          WHERE m."courseId" IN (${Prisma.join(courseIds)}) AND l."visibility" = CAST('VISIBLE' AS "LessonVisibility")
          GROUP BY m."courseId"
        `.catch(() => []);

        const completedRows = await prisma.$queryRaw<Array<{ courseId: string; count: bigint | number }>>`
          SELECT m."courseId", COUNT(lc."id")::bigint AS count
          FROM "LessonCompletion" lc
          JOIN "Lesson" l ON l."id" = lc."lessonId"
          JOIN "CourseModule" m ON m."id" = l."moduleId"
          WHERE lc."studentId" = ${user.id}
            AND m."courseId" IN (${Prisma.join(courseIds)})
            AND l."visibility" = CAST('VISIBLE' AS "LessonVisibility")
          GROUP BY m."courseId"
        `.catch(() => []);

        const totalMap = new Map(totalRows.map((row) => [row.courseId, Number(row.count)]));
        const completedMap = new Map(completedRows.map((row) => [row.courseId, Number(row.count)]));

        for (const courseId of courseIds) {
          const total = totalMap.get(courseId) ?? 0;
          const completed = completedMap.get(courseId) ?? 0;
          progressByCourseId.set(courseId, total > 0 ? Math.round((completed / total) * 100) : 0);
        }
      }
    }

    let pendingEnrollmentRequestCount = 0;
    if (isSuperAdminRole(role)) {
      await ensureEnrollmentRequestSchema();
      const rows = await prisma.$queryRaw<Array<{ count: bigint | number }>>`
        SELECT COUNT(*)::bigint AS count
        FROM "EnrollmentRequest"
        WHERE "status" = 'PENDING'
      `.catch(() => []);
      pendingEnrollmentRequestCount = Number(rows[0]?.count ?? 0);
    }

    const courseLocalizedById = new Map<
      string,
      { titleFr: string | null; descriptionFr: string | null; titleEs: string | null; descriptionEs: string | null }
    >();
    if (courses.length) {
      const courseIds = courses.map((course) => course.id);
      const rows = await prisma
        .$queryRaw<Array<{ id: string; titleFr: string | null; descriptionFr: string | null; titleEs: string | null; descriptionEs: string | null }>>`
        SELECT "id", "titleFr", "descriptionFr", "titleEs", "descriptionEs"
        FROM "Course"
        WHERE "id" IN (${Prisma.join(courseIds)})
      `
        .catch(() => []);
      for (const row of rows) {
        courseLocalizedById.set(row.id, {
          titleFr: row.titleFr ?? null,
          descriptionFr: row.descriptionFr ?? null,
          titleEs: row.titleEs ?? null,
          descriptionEs: row.descriptionEs ?? null,
        });
      }
    }

    return NextResponse.json({
      viewerId: user.id,
      courses: courses.map((course) => {
        const myEnrollment = course.enrollments.find((item) => item.studentId === user.id) ?? null;
        const localized =
          courseLocalizedById.get(course.id) ?? { titleFr: null, descriptionFr: null, titleEs: null, descriptionEs: null };
        return {
          id: course.id,
          code: course.code,
          title: course.title,
          titleFr: localized.titleFr,
          titleEs: localized.titleEs,
          description: course.description,
          descriptionFr: localized.descriptionFr,
          descriptionEs: localized.descriptionEs,
          programDetails: parseCourseProgramContent(course.programContent),
          startDate: course.startDate?.toISOString() ?? null,
          endDate: course.endDate?.toISOString() ?? null,
          visibility: course.visibility,
          accessState: getCourseAccessState({
            visibility: course.visibility,
            startDate: course.startDate,
            endDate: course.endDate,
          }),
          createdAt: course.createdAt.toISOString(),
          teacher: course.teacher
            ? {
                id: course.teacher.id,
                name: course.teacher.name,
                email: course.teacher.email,
                status: course.teacher.status,
              }
            : null,
          assignmentCount: course.assignments.length,
          enrollmentCount: course.enrollments.filter((item) => item.status === "ACTIVE").length,
          enrolledStudents: isSuperAdminRole(role)
            ? course.enrollments
                .filter((item) => item.status === "ACTIVE")
                .map((item) => ({
                  id: item.studentId,
                  name: item.student?.name ?? null,
                  email: item.student?.email ?? "",
                  status: item.status,
                }))
            : [],
          departmentHeads: departmentHeadsByCourseId.get(course.id) ?? [],
          myEnrollmentStatus: myEnrollment?.status ?? null,
          myEnrollmentRequestStatus: requestStatusByCourseId.get(course.id) ?? null,
          courseProgressPercent: progressByCourseId.get(course.id) ?? null,
        };
      }),
      teachers,
      students,
      departmentHeads,
      pendingEnrollmentRequestCount,
    });
  } catch (error) {
    if (error instanceof PermissionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Unable to load courses.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    if (!isSuperAdminRole(user.role)) {
      return NextResponse.json({ error: "Only Super Admin can create courses." }, { status: 403 });
    }

    const body = (await request.json()) as CreateBody;
    const title = body.title?.trim() ?? "";
    const titleFrInput = body.titleFr;
    const titleEsInput = body.titleEs;
    
    const normalizedProgramDetails = normalizeCourseProgramDetailsInput(body.programDetails);
    if (!normalizedProgramDetails.ok) {
      return NextResponse.json({ error: "Invalid program details format." }, { status: 400 });
    }
    const serializedProgramContent = serializeCourseProgramContent(normalizedProgramDetails.value);
    const description = normalizeDescription(body.description);
    const descriptionFr = normalizeDescription(body.descriptionFr);
    const descriptionEs = normalizeDescription(body.descriptionEs);
    const startDate = parseCourseDateInput(body.startDate);
    const endDate = parseCourseDateInput(body.endDate);
    const visibility =
      parseCourseVisibility(body.visibility ?? COURSE_VISIBILITY_DRAFT) ?? COURSE_VISIBILITY_DRAFT;

    const titleError = validateCourseTitle(title);
    if (titleError) return NextResponse.json({ error: titleError }, { status: 400 });

    const titleFr =
      titleFrInput === undefined || titleFrInput === null
        ? null
        : String(titleFrInput).trim();
    if (titleFrInput !== undefined) {
      const titleFrError = validateCourseTitle(titleFr ?? "");
      if (titleFrError) return NextResponse.json({ error: titleFrError }, { status: 400 });
    }

    const titleEs =
      titleEsInput === undefined || titleEsInput === null
        ? null
        : String(titleEsInput).trim();
    if (titleEsInput !== undefined) {
      const titleEsError = validateCourseTitle(titleEs ?? "");
      if (titleEsError) return NextResponse.json({ error: titleEsError }, { status: 400 });
    }
    
    if (!startDate || !endDate) {
      return NextResponse.json({ error: "Course start date and end date are required." }, { status: 400 });
    }
    const durationError = validateCourseDuration(startDate, endDate);
    if (durationError) return NextResponse.json({ error: durationError }, { status: 400 });
    if ((body.description ?? "").toString().length > COURSE_DESCRIPTION_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Course description must not exceed ${COURSE_DESCRIPTION_MAX_LENGTH} characters.` },
        { status: 400 }
      );
    }
    if ((body.descriptionFr ?? "").toString().length > COURSE_DESCRIPTION_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Course description must not exceed ${COURSE_DESCRIPTION_MAX_LENGTH} characters.` },
        { status: 400 }
      );
    }
    if ((body.descriptionEs ?? "").toString().length > COURSE_DESCRIPTION_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Course description must not exceed ${COURSE_DESCRIPTION_MAX_LENGTH} characters.` },
        { status: 400 }
      );
    }

    const teacherId = typeof body.teacherId === "string" && body.teacherId.trim() ? body.teacherId.trim() : null;
    const studentIds = Array.isArray(body.studentIds) ? body.studentIds : [];
    const departmentHeadIds = Array.isArray(body.departmentHeadIds) ? body.departmentHeadIds : [];
    const teacherValidation = await ensureTeacherIfProvided(teacherId);
    if (teacherValidation && !teacherValidation.ok) {
      return NextResponse.json({ error: teacherValidation.error }, { status: teacherValidation.status });
    }
    const studentsValidation = await validateStudentIds(studentIds);
    if (!studentsValidation.ok) {
      return NextResponse.json({ error: studentsValidation.error }, { status: studentsValidation.status });
    }
    const departmentHeadsValidation = await validateDepartmentHeadIds(departmentHeadIds);
    if (!departmentHeadsValidation.ok) {
      return NextResponse.json({ error: departmentHeadsValidation.error }, { status: departmentHeadsValidation.status });
    }
    await ensureCourseMetadataSchema().catch(() => {});
    await ensureDepartmentHeadCourseSchema();
    const { canWriteProgramContentWithPrismaClient } = await resolveCourseMetadataWriteSupport();

    const code = await generateUniqueCourseCode(title);

    const created = await prisma.$transaction(async (tx) => {
      const course = await tx.course.create({
        data: {
          code,
          title,
          ...(canWriteProgramContentWithPrismaClient ? { programContent: serializedProgramContent } : {}),
          description,
          startDate,
          endDate,
          visibility,
          teacherId,
        },
        include: {
          teacher: {
            select: { id: true, name: true, email: true, status: true },
          },
        },
      });

      if (studentsValidation.ids.length) {
        await tx.enrollment.createMany({
          data: studentsValidation.ids.map((studentId) => ({
            courseId: course.id,
            studentId,
            status: "ACTIVE",
          })),
          skipDuplicates: true,
        });
      }

      if (departmentHeadsValidation.ids.length) {
        for (const departmentHeadId of departmentHeadsValidation.ids) {
          const assignmentId = `dhc_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
          await tx.$executeRaw`
            INSERT INTO "DepartmentHeadCourseAssignment" ("id","courseId","departmentHeadId","assignedById","createdAt")
            VALUES (${assignmentId}, ${course.id}, ${departmentHeadId}, ${user.id}, NOW())
            ON CONFLICT ("courseId","departmentHeadId") DO NOTHING
          `;
        }
      }

      // programContent fallbacks handled below if needed
      if (!canWriteProgramContentWithPrismaClient) {
        await tx.$executeRaw`
          UPDATE "Course"
          SET "programContent" = ${serializedProgramContent}
          WHERE "id" = ${course.id}
        `.catch(() => {});
      }

      await tx.$executeRaw`
        UPDATE "Course"
        SET "titleFr" = ${titleFr},
            "descriptionFr" = ${descriptionFr}
        WHERE "id" = ${course.id}
      `.catch(() => {});

      await tx.$executeRaw`
        UPDATE "Course"
        SET "titleEs" = ${titleEs},
            "descriptionEs" = ${descriptionEs}
        WHERE "id" = ${course.id}
      `.catch(() => {});

      return course;
    });

    try {
      await ensureEngagementDiscussionSchema();
      const existingDiscussion = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "EngagementDiscussion"
        WHERE "courseId" = ${created.id}
        LIMIT 1
      `;
      const firstModule = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "CourseModule"
        WHERE "courseId" = ${created.id}
        ORDER BY "position" ASC, "createdAt" ASC
        LIMIT 1
      `;
      if (!existingDiscussion[0] && firstModule[0]) {
        const discussionId = `dsc_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
        await prisma.$executeRaw`
          INSERT INTO "EngagementDiscussion"
            ("id","courseId","moduleId","title","prompt","openAt","closeAt","allowLate","isLocked","createdById","createdAt","updatedAt")
          VALUES
            (
              ${discussionId},
              ${created.id},
              ${firstModule[0].id},
              ${`General Discussion - ${created.title}`},
              ${`Introduce yourself and share your learning goals for ${created.title}. Reply to at least two classmates.`},
              ${created.startDate},
              ${created.endDate},
              ${true},
              ${false},
              ${user.id},
              NOW(),
              NOW()
            )
        `;
      }
    } catch {
      // Avoid blocking course creation if engagement bootstrap is temporarily unavailable.
    }

    return NextResponse.json(
      {
        ok: true,
        course: {
          id: created.id,
          code: created.code,
          title: created.title,
          titleFr,
          titleEs,
          description: created.description,
          descriptionFr,
          descriptionEs,
          programDetails: normalizedProgramDetails.value,
          startDate: created.startDate?.toISOString() ?? null,
          endDate: created.endDate?.toISOString() ?? null,
          visibility: created.visibility,
          accessState: getCourseAccessState({
            visibility: created.visibility,
            startDate: created.startDate,
            endDate: created.endDate,
          }),
          createdAt: created.createdAt.toISOString(),
          teacher: created.teacher,
          assignmentCount: 0,
          enrollmentCount: 0,
          myEnrollmentStatus: null,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof PermissionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (isCourseSchemaCompatibilityError(error)) {
      return NextResponse.json(
        { error: COURSE_SCHEMA_MISMATCH_MESSAGE },
        { status: 503 }
      );
    }
    const message = error instanceof Error ? error.message : "Unable to create course.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    if (!isSuperAdminRole(user.role)) {
      return NextResponse.json({ error: "Only Super Admin can update courses." }, { status: 403 });
    }

    const body = (await request.json()) as UpdateBody;

    const courseId = body.courseId?.trim() ?? "";
    if (!courseId) {
      return NextResponse.json({ error: "courseId is required." }, { status: 400 });
    }

    await ensureCourseMetadataSchema().catch(() => {});
    const { canWriteProgramContentWithPrismaClient } = await resolveCourseMetadataWriteSupport();

    const access = await canManageCourse(courseId, user);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    let existing:
        | {
          id: string;
          title: string;
          titleFr: string | null;
          titleEs: string | null;
          description: string | null;
          descriptionFr: string | null;
          descriptionEs: string | null;
          programContent: string | null;
          startDate: Date | null;
          endDate: Date | null;
          teacherId: string | null;
          visibility: CourseVisibilityValue;
          legacySchema: boolean;
        }
      | null = null;
    try {
      if (canWriteProgramContentWithPrismaClient) {
        const result = await prisma.course.findUnique({
          where: { id: courseId },
          select: {
            id: true,
            title: true,
            description: true,
            programContent: true,
            startDate: true,
            endDate: true,
            teacherId: true,
            visibility: true,
          },
        });
        existing = result
          ? { ...result, titleFr: null, descriptionFr: null, titleEs: null, descriptionEs: null, legacySchema: false }
          : null;
      } else {
          const result = await prisma.course.findUnique({
          where: { id: courseId },
          select: {
            id: true,
            title: true,
            description: true,
            startDate: true,
            endDate: true,
            teacherId: true,
            visibility: true,
          },
        });
        if (result) {
          let programContent: string | null = null;
          try {
            const programContentRows = await prisma.$queryRaw<Array<{ programContent: string | null }>>`
              SELECT "programContent"
              FROM "Course"
              WHERE "id" = ${courseId}
              LIMIT 1
            `;
            programContent = programContentRows[0]?.programContent ?? null;
          } catch {
            programContent = null;
          }
          existing = {
            ...result,
            titleFr: null,
            descriptionFr: null,
            titleEs: null,
            descriptionEs: null,
            programContent,
            legacySchema: false,
          };
        } else {
          existing = null;
        }
      }
    } catch (error) {
      if (!isCourseSchemaCompatibilityError(error)) throw error;
      const legacy = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true, title: true, description: true, teacherId: true },
      });
      existing = legacy
        ? {
            ...legacy,
            titleFr: null,
            descriptionFr: null,
            titleEs: null,
            descriptionEs: null,
            programContent: null,
            startDate: null,
            endDate: null,
            visibility: COURSE_VISIBILITY_PUBLISHED,
            legacySchema: true,
          }
        : null;
    }
    if (!existing) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    try {
      const rows = await prisma.$queryRaw<Array<{ titleFr: string | null; descriptionFr: string | null; titleEs: string | null; descriptionEs: string | null }>>`
        SELECT "titleFr", "descriptionFr", "titleEs", "descriptionEs"
        FROM "Course"
        WHERE "id" = ${courseId}
        LIMIT 1
      `;
      existing.titleFr = rows[0]?.titleFr ?? null;
      existing.descriptionFr = rows[0]?.descriptionFr ?? null;
      existing.titleEs = rows[0]?.titleEs ?? null;
      existing.descriptionEs = rows[0]?.descriptionEs ?? null;
    } catch {
      existing.titleFr = null;
      existing.descriptionFr = null;
      existing.titleEs = null;
      existing.descriptionEs = null;
    }

    const data: Prisma.CourseUpdateInput = {};
    let pendingProgramContentUpdate: string | null | undefined = undefined;
    let pendingTitleFrUpdate: string | null | undefined = undefined;
    let pendingDescriptionFrUpdate: string | null | undefined = undefined;
    let pendingTitleEsUpdate: string | null | undefined = undefined;
    let pendingDescriptionEsUpdate: string | null | undefined = undefined;

    if (body.title !== undefined) {
      const title = body.title.trim();
      const titleError = validateCourseTitle(title);
      if (titleError) return NextResponse.json({ error: titleError }, { status: 400 });
      data.title = title;
    }

    if (body.titleFr !== undefined) {
      const titleFr = String(body.titleFr ?? "").trim();
      const titleFrError = validateCourseTitle(titleFr);
      if (titleFrError) return NextResponse.json({ error: titleFrError }, { status: 400 });
      pendingTitleFrUpdate = titleFr;
    }

    if (body.titleEs !== undefined) {
      const titleEs = String(body.titleEs ?? "").trim();
      const titleEsError = validateCourseTitle(titleEs);
      if (titleEsError) return NextResponse.json({ error: titleEsError }, { status: 400 });
      pendingTitleEsUpdate = titleEs || null;
    }

    if (body.description !== undefined) {
      if (typeof body.description === "string" && body.description.length > COURSE_DESCRIPTION_MAX_LENGTH) {
        return NextResponse.json(
          { error: `Course description must not exceed ${COURSE_DESCRIPTION_MAX_LENGTH} characters.` },
          { status: 400 }
        );
      }
      data.description = normalizeDescription(body.description);
    }

    if (body.descriptionFr !== undefined) {
      if (typeof body.descriptionFr === "string" && body.descriptionFr.length > COURSE_DESCRIPTION_MAX_LENGTH) {
        return NextResponse.json(
          { error: `Course description must not exceed ${COURSE_DESCRIPTION_MAX_LENGTH} characters.` },
          { status: 400 }
        );
      }
      pendingDescriptionFrUpdate = normalizeDescription(body.descriptionFr);
    }

    if (body.descriptionEs !== undefined) {
      if (typeof body.descriptionEs === "string" && body.descriptionEs.length > COURSE_DESCRIPTION_MAX_LENGTH) {
        return NextResponse.json(
          { error: `Course description must not exceed ${COURSE_DESCRIPTION_MAX_LENGTH} characters.` },
          { status: 400 }
        );
      }
      pendingDescriptionEsUpdate = normalizeDescription(body.descriptionEs);
    }

    

    if (body.programDetails !== undefined) {
      const normalizedProgramDetails = normalizeCourseProgramDetailsInput(body.programDetails);
      if (!normalizedProgramDetails.ok) {
        return NextResponse.json({ error: "Invalid program details format." }, { status: 400 });
      }
      const serializedProgramContent = serializeCourseProgramContent(normalizedProgramDetails.value);
      if (canWriteProgramContentWithPrismaClient) {
        data.programContent = serializedProgramContent;
      } else {
        pendingProgramContentUpdate = serializedProgramContent;
      }
    }

    let nextStartDate = existing.startDate;
    let nextEndDate = existing.endDate;

    if (body.startDate !== undefined || body.endDate !== undefined) {
      if (existing.legacySchema) {
        nextStartDate = null;
        nextEndDate = null;
      } else {
        const startDate = parseCourseDateInput(body.startDate);
        const endDate = parseCourseDateInput(body.endDate);
        if (!startDate || !endDate) {
          return NextResponse.json({ error: "Course start date and end date are required." }, { status: 400 });
        }
        const durationError = validateCourseDuration(startDate, endDate);
        if (durationError) return NextResponse.json({ error: durationError }, { status: 400 });
        data.startDate = startDate;
        data.endDate = endDate;
        // nextStartDate = startDate;
        // nextEndDate = endDate;
      }
    }

    const studentIds = Array.isArray(body.studentIds) ? body.studentIds : undefined;
    const departmentHeadIds = Array.isArray(body.departmentHeadIds) ? body.departmentHeadIds : undefined;

    if (body.teacherId !== undefined) {
      if (body.teacherId === null || body.teacherId === "") {
        data.teacher = { disconnect: true };
      } else {
        const teacherId = body.teacherId.trim();
        const teacherValidation = await ensureTeacherIfProvided(teacherId);
        if (teacherValidation && !teacherValidation.ok) {
          return NextResponse.json({ error: teacherValidation.error }, { status: teacherValidation.status });
        }
        data.teacher = { connect: { id: teacherId } };
      }
    }

    if (body.visibility !== undefined) {
      if (!existing.legacySchema) {
        const visibility = parseCourseVisibility(body.visibility);
        if (!visibility) {
          return NextResponse.json({ error: "Invalid course visibility value." }, { status: 400 });
        }
        data.visibility = visibility;
      }
    }

    const hasDirectDataUpdates = Object.keys(data).length > 0;
    const hasRawFallbackUpdates =
      pendingProgramContentUpdate !== undefined ||
      pendingTitleFrUpdate !== undefined ||
      pendingDescriptionFrUpdate !== undefined ||
      pendingTitleEsUpdate !== undefined ||
      pendingDescriptionEsUpdate !== undefined;

    if (!hasDirectDataUpdates && !hasRawFallbackUpdates) {
      if (!Array.isArray(studentIds) && !Array.isArray(departmentHeadIds)) {
        return NextResponse.json({ error: "At least one field is required to update." }, { status: 400 });
      }
    }
    const studentsValidation =
      studentIds === undefined ? null : await validateStudentIds(studentIds);
    if (studentsValidation && !studentsValidation.ok) {
      return NextResponse.json({ error: studentsValidation.error }, { status: studentsValidation.status });
    }
    const departmentHeadsValidation =
      departmentHeadIds === undefined ? null : await validateDepartmentHeadIds(departmentHeadIds);
    if (departmentHeadsValidation && !departmentHeadsValidation.ok) {
      return NextResponse.json({ error: departmentHeadsValidation.error }, { status: departmentHeadsValidation.status });
    }
    await ensureDepartmentHeadCourseSchema();

    const updated = await prisma.$transaction(async (tx) => {
      if (studentsValidation) {
        const desiredIds = new Set(studentsValidation.ids);
        await tx.enrollment.updateMany({
          where: { courseId, studentId: { notIn: Array.from(desiredIds) } },
          data: { status: "DROPPED" },
        });
        for (const studentId of studentsValidation.ids) {
          await tx.enrollment.upsert({
            where: { courseId_studentId: { courseId, studentId } },
            create: { courseId, studentId, status: "ACTIVE" },
            update: { status: "ACTIVE" },
          });
        }
      }

      if (departmentHeadsValidation) {
        await tx.$executeRaw`DELETE FROM "DepartmentHeadCourseAssignment" WHERE "courseId" = ${courseId}`;
        for (const departmentHeadId of departmentHeadsValidation.ids) {
          const assignmentId = `dhc_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
          await tx.$executeRaw`
            INSERT INTO "DepartmentHeadCourseAssignment" ("id","courseId","departmentHeadId","assignedById","createdAt")
            VALUES (${assignmentId}, ${courseId}, ${departmentHeadId}, ${user.id}, NOW())
            ON CONFLICT ("courseId","departmentHeadId") DO NOTHING
          `;
        }
      }

      if (existing.legacySchema) {
        const updatedCourse = hasDirectDataUpdates
          ? await tx.course.update({
              where: { id: courseId },
              data,
              include: {
                teacher: {
                  select: { id: true, name: true, email: true, status: true },
                },
                assignments: { select: { id: true } },
                enrollments: {
                  where: { status: "ACTIVE" },
                  select: {
                    id: true,
                    studentId: true,
                    status: true,
                    student: {
                      select: { id: true, name: true, email: true },
                    },
                  },
                },
              },
            })
          : await tx.course.findUnique({
              where: { id: courseId },
              include: {
                teacher: {
                  select: { id: true, name: true, email: true, status: true },
                },
                assignments: { select: { id: true } },
                enrollments: {
                  where: { status: "ACTIVE" },
                  select: {
                    id: true,
                    studentId: true,
                    status: true,
                    student: {
                      select: { id: true, name: true, email: true },
                    },
                  },
                },
              },
            });
        if (!updatedCourse) {
          throw new Error("Course not found.");
        }
        if (pendingProgramContentUpdate !== undefined) {
          await tx.$executeRaw`
            UPDATE "Course"
            SET "programContent" = ${pendingProgramContentUpdate}
            WHERE "id" = ${courseId}
          `.catch(() => {});
        }
        return updatedCourse;
      }

      const updatedCourse = hasDirectDataUpdates
        ? await tx.course.update({
            where: { id: courseId },
            data,
            include: {
              teacher: {
                select: { id: true, name: true, email: true, status: true },
              },
              assignments: { select: { id: true } },
              enrollments: {
                where: { status: "ACTIVE" },
                select: {
                  id: true,
                  studentId: true,
                  status: true,
                  student: {
                    select: { id: true, name: true, email: true },
                  },
                },
              },
            },
          })
        : await tx.course.findUnique({
            where: { id: courseId },
            include: {
              teacher: {
                select: { id: true, name: true, email: true, status: true },
              },
              assignments: { select: { id: true } },
              enrollments: {
                where: { status: "ACTIVE" },
                select: {
                  id: true,
                  studentId: true,
                  status: true,
                  student: {
                    select: { id: true, name: true, email: true },
                  },
                },
              },
            },
          });
      if (!updatedCourse) {
        throw new Error("Course not found.");
      }
      if (pendingProgramContentUpdate !== undefined) {
        await tx.$executeRaw`
          UPDATE "Course"
          SET "programContent" = ${pendingProgramContentUpdate}
          WHERE "id" = ${courseId}
        `.catch(() => {});
      }
      if (pendingTitleFrUpdate !== undefined || pendingDescriptionFrUpdate !== undefined) {
        const nextTitleFr = pendingTitleFrUpdate !== undefined ? pendingTitleFrUpdate : existing.titleFr;
        const nextDescriptionFr =
          pendingDescriptionFrUpdate !== undefined ? pendingDescriptionFrUpdate : existing.descriptionFr;
        await tx.$executeRaw`
          UPDATE "Course"
          SET "titleFr" = ${nextTitleFr},
              "descriptionFr" = ${nextDescriptionFr}
          WHERE "id" = ${courseId}
        `.catch(() => {});
      }
      if (pendingTitleEsUpdate !== undefined || pendingDescriptionEsUpdate !== undefined) {
        const nextTitleEs = pendingTitleEsUpdate !== undefined ? pendingTitleEsUpdate : existing.titleEs;
        const nextDescriptionEs =
          pendingDescriptionEsUpdate !== undefined ? pendingDescriptionEsUpdate : existing.descriptionEs;
        await tx.$executeRaw`
          UPDATE "Course"
          SET "titleEs" = ${nextTitleEs},
              "descriptionEs" = ${nextDescriptionEs}
          WHERE "id" = ${courseId}
        `.catch(() => {});
      }
      return updatedCourse;
    });

    const updatedStartDate =
      "startDate" in updated ? (updated.startDate as Date | null | undefined) ?? null : null;
    const updatedEndDate =
      "endDate" in updated ? (updated.endDate as Date | null | undefined) ?? null : null;
    const updatedVisibility =
      "visibility" in updated
        ? (updated.visibility as CourseVisibilityValue | undefined) ?? COURSE_VISIBILITY_PUBLISHED
        : COURSE_VISIBILITY_PUBLISHED;
    const updatedProgramDetails =
      pendingProgramContentUpdate !== undefined
        ? parseCourseProgramContent(pendingProgramContentUpdate)
        : "programContent" in updated
          ? parseCourseProgramContent((updated.programContent as string | null | undefined) ?? null)
          : parseCourseProgramContent(existing.programContent);
    const updatedTitleFr = pendingTitleFrUpdate !== undefined ? pendingTitleFrUpdate : existing.titleFr;
    const updatedDescriptionFr =
      pendingDescriptionFrUpdate !== undefined ? pendingDescriptionFrUpdate : existing.descriptionFr;
    const updatedTitleEs = pendingTitleEsUpdate !== undefined ? pendingTitleEsUpdate : existing.titleEs;
    const updatedDescriptionEs =
      pendingDescriptionEsUpdate !== undefined ? pendingDescriptionEsUpdate : existing.descriptionEs;

    return NextResponse.json({
      ok: true,
      course: {
        id: updated.id,
        code: updated.code,
        title: updated.title,
        titleFr: updatedTitleFr,
        titleEs: updatedTitleEs,
        description: updated.description,
        descriptionFr: updatedDescriptionFr,
        descriptionEs: updatedDescriptionEs,
        programDetails: updatedProgramDetails,
        startDate: existing.legacySchema ? null : updatedStartDate?.toISOString() ?? null,
        endDate: existing.legacySchema ? null : updatedEndDate?.toISOString() ?? null,
        visibility: existing.legacySchema ? COURSE_VISIBILITY_PUBLISHED : updatedVisibility,
        accessState: getCourseAccessState({
          visibility: existing.legacySchema ? COURSE_VISIBILITY_PUBLISHED : updatedVisibility,
          startDate: existing.legacySchema ? null : updatedStartDate,
          endDate: existing.legacySchema ? null : updatedEndDate,
        }),
        createdAt: updated.createdAt.toISOString(),
        teacher: updated.teacher,
        assignmentCount: updated.assignments.length,
        enrollmentCount: updated.enrollments.length,
        enrolledStudents: updated.enrollments.map((item) => ({
          id: item.studentId,
          name: item.student?.name ?? null,
          email: item.student?.email ?? "",
          status: item.status,
        })),
        myEnrollmentStatus: null,
      },
    });
  } catch (error) {
    if (error instanceof PermissionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (isCourseSchemaCompatibilityError(error)) {
      return NextResponse.json(
        { error: COURSE_SCHEMA_MISMATCH_MESSAGE },
        { status: 503 }
      );
    }
    const message = error instanceof Error ? error.message : "Unable to update course.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    if (!isSuperAdminRole(user.role)) {
      return NextResponse.json({ error: "Only Super Admin can delete courses." }, { status: 403 });
    }

    const body = (await request.json()) as DeleteBody;
    const courseId = body.courseId?.trim() ?? "";
    if (!courseId) {
      return NextResponse.json({ error: "courseId is required." }, { status: 400 });
    }

    await ensureCourseMetadataSchema().catch(() => {});

    const access = await canManageCourse(courseId, user);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const [assignmentCount, discussionCount, enrollmentCount] = await Promise.all([
      prisma.assignment.count({ where: { courseId } }),
      prisma.discussion.count({ where: { courseId } }),
      prisma.enrollment.count({ where: { courseId } }),
    ]);

    await ensureDepartmentHeadCourseSchema();
    await prisma.$executeRaw`DELETE FROM "DepartmentHeadCourseAssignment" WHERE "courseId" = ${courseId}`;
    await prisma.course.delete({ where: { id: courseId } });

    return NextResponse.json({
      ok: true,
      deleted: { courseId, assignmentCount, discussionCount, enrollmentCount },
    });
  } catch (error) {
    if (error instanceof PermissionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (isCourseSchemaCompatibilityError(error)) {
      return NextResponse.json(
        { error: COURSE_SCHEMA_MISMATCH_MESSAGE },
        { status: 503 }
      );
    }
    const message = error instanceof Error ? error.message : "Unable to delete course.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
