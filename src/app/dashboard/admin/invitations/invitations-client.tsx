"use client";

import { useLanguage } from "@/components/language-provider";
import { FormEvent, useEffect, useState } from "react";

type InviteRole = "SUPER_ADMIN" | "TEACHER" | "STUDENT" | "DEPARTMENT_HEAD";

type InvitationsClientProps = {
  initialRole?: InviteRole;
};

type LocationOption = {
  name: string;
  code: string;
};

export function InvitationsClient({ initialRole = "TEACHER" }: InvitationsClientProps) {
  const { t } = useLanguage();
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [selectedRole, setSelectedRole] = useState<InviteRole>(initialRole);
  const [countries, setCountries] = useState<LocationOption[]>([]);
  const [states, setStates] = useState<LocationOption[]>([]);
  const [country, setCountry] = useState("");
  const [state, setState] = useState("");

  useEffect(() => {
    let active = true;
    const loadCountries = async () => {
      try {
        const response = await fetch("/api/locations");
        const raw = await response.text();
        const result = raw ? (JSON.parse(raw) as { countries?: LocationOption[] }) : {};
        if (active) {
          setCountries(result.countries ?? []);
        }
      } catch {
        if (active) {
          setCountries([]);
        }
      }
    };
    void loadCountries();
    return () => {
      active = false;
    };
  }, []);

  const loadStates = async (countryName: string) => {
    const selectedCountry = countries.find((item) => item.name === countryName);
    if (!selectedCountry) {
      setStates([]);
      return;
    }

    try {
      const response = await fetch(`/api/locations?countryCode=${encodeURIComponent(selectedCountry.code)}`);
      const raw = await response.text();
      const result = raw ? (JSON.parse(raw) as { states?: LocationOption[] }) : {};
      setStates(result.states ?? []);
    } catch {
      setStates([]);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setWarning("");
    setInviteUrl("");
    setIsPending(true);

    try {
      const formData = new FormData(event.currentTarget);
      const email = String(formData.get("email") ?? "");
      const firstName = String(formData.get("firstName") ?? "");
      const lastName = String(formData.get("lastName") ?? "");
      const phone = String(formData.get("phone") ?? "");
      const role = selectedRole;
      const department = String(formData.get("department") ?? "");
      const subjects = String(formData.get("subjects") ?? "");
      const employeeId = String(formData.get("employeeId") ?? "");
      const guardianName = String(formData.get("guardianName") ?? "");
      const guardianPhone = String(formData.get("guardianPhone") ?? "");
      const country = String(formData.get("country") ?? "");
      const state = String(formData.get("state") ?? "");
      const studentId = String(formData.get("studentId") ?? "");

      const response = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          firstName,
          lastName,
          phone,
          role,
          department,
          subjects,
          employeeId,
          guardianName,
          guardianPhone,
          country,
          state,
          studentId,
        }),
      });

      const raw = await response.text();
      const result = raw ? (JSON.parse(raw) as { error?: string; warning?: string; inviteUrl?: string }) : {};

      if (!response.ok) {
        if (result.inviteUrl) {
          setInviteUrl(result.inviteUrl);
        }
        setError(result.error ?? t("error.createInvitation") ?? "Could not create invitation.");
        return;
      }

      setInviteUrl(result.inviteUrl ?? "");
      setWarning(result.warning ?? "");
    } catch {
      setError(t("error.createInvitation") ?? "Could not create invitation.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <>
      <span className="brand-chip brand-chip-accent">
        <span className="brand-accent-dot" />
        {t("resource.enrollment") || "Enrollment"}
      </span>
      <h1 className="brand-title brand-title-gradient mt-3 text-3xl font-semibold">
        {t("invitations.title") || "Admin Invitations"}
      </h1>
      <p className="brand-muted mt-2 text-sm">
        {t("invitations.subtitle") || "Invite admins, teachers, department heads, or students."}
      </p>

      <p className="brand-section-title mt-6">{t("invitations.detailsTitle") || "Invite Details"}</p>
      <form onSubmit={onSubmit} className="mt-6 grid gap-5">
        <div className="brand-panel p-4">
          <p className="brand-section-title">{t("invitations.profileBasicsTitle") || "Profile Basics"}</p>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <label className="grid gap-1.5 md:col-span-2">
              <span className="brand-label">{t("label.role") || "Role"}</span>
              <select
                className="brand-input"
                name="role"
                value={selectedRole}
                onChange={(event) => setSelectedRole(event.currentTarget.value as InviteRole)}
              >
                <option value="SUPER_ADMIN">{t("roleLabel.administrator") || "Admin"}</option>
                <option value="TEACHER">{t("roleLabel.faculty") || "Teacher"}</option>
                <option value="DEPARTMENT_HEAD">{t("roleLabel.departmentHead") || "Department Head"}</option>
                <option value="STUDENT">{t("roleLabel.student") || "Student"}</option>
              </select>
              <span className="brand-helper">
                {t("invitations.roleHint") || "Choose the invitation type first."}
              </span>
            </label>

            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.firstName") || "First Name"}</span>
              <input className="brand-input" type="text" name="firstName" required />
            </label>

            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.lastName") || "Last Name"}</span>
              <input className="brand-input" type="text" name="lastName" required />
            </label>

            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.phoneNumber") || "Phone Number"}</span>
              <input className="brand-input" type="tel" name="phone" required placeholder={t('placeholder.examplePhone')} />
            </label>

            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.email") || "Email"}</span>
              <input className="brand-input" type="email" name="email" required placeholder={t('placeholder.exampleEmail')} />
            </label>

            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.country") || "Country"}</span>
              <select
                className="brand-input"
                name="country"
                value={country}
                onChange={async (event) => {
                  const value = event.currentTarget.value;
                  setCountry(value);
                  setState("");
                  if (value) {
                    await loadStates(value);
                  } else {
                    setStates([]);
                  }
                }}
                required
              >
                <option value="">{t("adminUsers.selectCountry") || "Select country"}</option>
                {countries.map((item) => (
                  <option key={item.code} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-1.5">
              <span className="brand-label">{t("label.state") || "State"}</span>
              <select
                className="brand-input"
                name="state"
                value={state}
                onChange={(event) => setState(event.currentTarget.value)}
                disabled={!country}
                required
              >
                <option value="">{t("adminUsers.selectState") || "Select state"}</option>
                {states.map((item) => (
                  <option key={item.code} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {selectedRole === "TEACHER" ? (
          <div className="brand-panel p-4">
            <p className="brand-section-title">
              {t("invitations.teacherProfileTitle") || "Teacher Profile"}
            </p>
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              <label className="grid gap-1.5">
                <span className="brand-label">{t("invitations.department") || "Department"}</span>
                <input
                  className="brand-input"
                  type="text"
                  name="department"
                  required
                  placeholder="Science"
                />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{t("invitations.subjects") || "Subjects"}</span>
                <input className="brand-input" type="text" name="subjects" placeholder="Math, Physics" required />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{t("invitations.employeeId") || "Employee ID"}</span>
                <input className="brand-input" type="text" name="employeeId" required placeholder="TCH-1048" />
              </label>
            </div>
          </div>
        ) : null}

        {selectedRole === "STUDENT" ? (
          <div className="brand-panel p-4">
            <p className="brand-section-title">{t("invitations.studentProfileTitle") || "Student Profile"}</p>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <label className="grid gap-1.5 md:col-span-2">
                <span className="brand-label">{t("label.studentId") || "Student ID"}</span>
                <input
                  className="brand-input"
                  type="text"
                  name="studentId"
                  required
                  placeholder="STU-0001"
                />
                <span className="text-xs text-[#3a689f]">
                  {t("invitations.studentIdHint") ||
                    "Student ID is manually assigned by admin on student registration."}
                </span>
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{t("invitations.department") || "Department"}</span>
                <input className="brand-input" type="text" name="department" required placeholder="Science" />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{t("invitations.guardianName") || "Guardian Name"}</span>
                <input className="brand-input" type="text" name="guardianName" required />
              </label>
              <label className="grid gap-1.5">
                <span className="brand-label">{t("invitations.guardianPhone") || "Guardian Phone"}</span>
                <input className="brand-input" type="tel" name="guardianPhone" required placeholder="+1 000 000 0000" />
              </label>
            </div>
          </div>
        ) : null}

        <div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {warning ? <p className="text-sm text-amber-700">{warning}</p> : null}
        </div>

        <button className="btn-brand-primary w-full px-4 py-2.5 disabled:opacity-60" disabled={isPending}>
          {isPending
            ? t("status.creatingInvite") || "Creating invite..."
            : t("action.createInvitation") || "Create Invitation"}
        </button>
      </form>

      {inviteUrl ? (
        <p className="mt-4 text-sm font-semibold text-emerald-700">
          {t("success.invitationSent") || "Invitation sent successfully."}
        </p>
      ) : null}
    </>
  );
}
