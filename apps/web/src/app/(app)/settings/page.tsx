"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { updateMeSchema } from "@med/shared";
import {
  Button,
  Card,
  Field,
  Notice,
  PageHeader,
  SectionTitle,
  Select,
} from "../../../components/ui";
import { describeError, fieldErrors, zodFieldErrors } from "../../../lib/errors";
import { useSession } from "../../../lib/session";
import { formatIsoDate } from "../../../lib/time";

const FALLBACK_ZONES = [
  "UTC",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "America/Chicago",
  "America/Los_Angeles",
  "America/New_York",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Riyadh",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Europe/Berlin",
  "Europe/London",
  "Europe/Paris",
];

function availableZones(current: string): string[] {
  let zones: string[] = FALLBACK_ZONES;
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (supported && supported.length > 0) {
      zones = supported;
    }
  } catch {
    // Older browsers keep the short list.
  }
  return zones.includes(current) ? zones : [current, ...zones];
}

export default function SettingsPage() {
  const { client, user, updateUser, logout } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();

  const zones = useMemo(() => availableZones(user?.timezone ?? "UTC"), [user?.timezone]);

  const [name, setName] = useState(user?.name ?? "");
  const [timezone, setTimezone] = useState(user?.timezone ?? "UTC");
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const [confirmEmail, setConfirmEmail] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (!user) {
    return null;
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileSaved(false);
    setProfileError(null);
    const parsed = updateMeSchema.safeParse({ name, timezone });
    if (!parsed.success) {
      setProfileErrors(zodFieldErrors(parsed.error.issues));
      return;
    }
    setProfileErrors({});
    setSavingProfile(true);
    try {
      const updated = await client.updateMe(parsed.data);
      updateUser(updated);
      setProfileSaved(true);
    } catch (error) {
      setProfileErrors(fieldErrors(error));
      setProfileError(describeError(error, "Your profile was not saved."));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordErrors({ confirmPassword: "The two passwords do not match" });
      return;
    }
    const parsed = updateMeSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setPasswordErrors(zodFieldErrors(parsed.error.issues));
      return;
    }
    setPasswordErrors({});
    setSavingPassword(true);
    try {
      await client.updateMe(parsed.data);
      // The API revoked every refresh token, so this browser must sign in again.
      await logout();
      router.replace("/login?reason=password-changed");
    } catch (error) {
      setPasswordErrors(fieldErrors(error));
      setPasswordError(describeError(error, "The password was not changed."));
    } finally {
      setSavingPassword(false);
    }
  }

  async function deleteAccount() {
    setDeleteError(null);
    setDeleting(true);
    try {
      await client.deleteMe();
      queryClient.clear();
      await logout();
      router.replace("/login");
    } catch (error) {
      setDeleteError(describeError(error, "The account was not deleted."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Settings"
        title="Your account"
        subtitle="Update your name and time zone, change the password or close the account."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <form className="space-y-4" onSubmit={(event) => void saveProfile(event)} noValidate>
            <div>
              <SectionTitle>Profile</SectionTitle>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                The time zone decides which calendar day a dose belongs to and how clock times are
                shown.
              </p>
            </div>

            {profileSaved ? (
              <Notice tone="success" title="Saved">
                Your profile is up to date.
              </Notice>
            ) : null}
            {profileError ? (
              <Notice tone="danger" title="Not saved">
                {profileError}
              </Notice>
            ) : null}

            <Field
              label="Name"
              name="name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setProfileSaved(false);
              }}
              error={profileErrors.name}
              maxLength={80}
              autoComplete="name"
              required
            />
            <Select
              label="Time zone"
              name="timezone"
              value={timezone}
              onChange={(event) => {
                setTimezone(event.target.value);
                setProfileSaved(false);
              }}
              error={profileErrors.timezone}
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </Select>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Email: <span className="font-semibold">{user.email}</span>
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Member since {formatIsoDate(user.createdAt.slice(0, 10))}
            </p>
            <Button type="submit" loading={savingProfile}>
              Save profile
            </Button>
          </form>
        </Card>

        <Card>
          <form className="space-y-4" onSubmit={(event) => void savePassword(event)} noValidate>
            <div>
              <SectionTitle>Password</SectionTitle>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Changing the password signs out every device, including this browser and the phone
                app.
              </p>
            </div>

            {passwordError ? (
              <Notice tone="danger" title="Not changed">
                {passwordError}
              </Notice>
            ) : null}

            <Field
              label="Current password"
              type="password"
              name="currentPassword"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              error={passwordErrors.currentPassword}
              required
            />
            <Field
              label="New password"
              type="password"
              name="newPassword"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              error={passwordErrors.newPassword}
              hint="At least 10 characters."
              required
            />
            <Field
              label="Repeat new password"
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              error={passwordErrors.confirmPassword}
              required
            />
            <Button type="submit" variant="secondary" loading={savingPassword}>
              Change password
            </Button>
          </form>
        </Card>
      </div>

      <Card tone="muted">
        <SectionTitle>Reminders</SectionTitle>
        <div className="mt-2 space-y-2 text-sm text-slate-600 dark:text-slate-300">
          <p>
            Reminders are delivered by the Med Reminder phone app, where the schedule, notification
            permission and quiet hours live. This web dashboard manages the same account data but
            does not send notifications.
          </p>
          <p>
            Open the phone app, choose Settings, then Reminders to turn notifications on or off and
            set the reminder options for that device.
          </p>
        </div>
      </Card>

      <Card>
        <SectionTitle>Close the account</SectionTitle>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
          Deleting the account removes your medicines, schedules, dose history, scans and photos.
          This cannot be undone.
        </p>

        {deleteError ? (
          <div className="mt-3">
            <Notice tone="danger" title="Not deleted">
              {deleteError}
            </Notice>
          </div>
        ) : null}

        {confirmingDelete ? (
          <div className="mt-4 space-y-3">
            <Field
              label={`Type ${user.email} to confirm`}
              value={confirmEmail}
              onChange={(event) => setConfirmEmail(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Confirm account deletion"
            >
              <Button
                variant="danger"
                loading={deleting}
                disabled={confirmEmail.trim().toLowerCase() !== user.email}
                onClick={() => void deleteAccount()}
              >
                Delete my account forever
              </Button>
              <Button
                variant="secondary"
                disabled={deleting}
                onClick={() => {
                  setConfirmingDelete(false);
                  setConfirmEmail("");
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="danger" className="mt-4" onClick={() => setConfirmingDelete(true)}>
            Delete account
          </Button>
        )}
      </Card>
    </div>
  );
}
