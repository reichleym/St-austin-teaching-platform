-- Add Spanish localization fields (parallel to existing French fields)
ALTER TABLE "Course" ADD COLUMN IF NOT EXISTS "titleEs" TEXT;
ALTER TABLE "Course" ADD COLUMN IF NOT EXISTS "descriptionEs" TEXT;

ALTER TABLE "Program" ADD COLUMN IF NOT EXISTS "programTypeEs" TEXT;
ALTER TABLE "Program" ADD COLUMN IF NOT EXISTS "programDurationEs" TEXT;
ALTER TABLE "Program" ADD COLUMN IF NOT EXISTS "degreeLevelEs" TEXT;
ALTER TABLE "Program" ADD COLUMN IF NOT EXISTS "fieldOfStudyEs" TEXT;
