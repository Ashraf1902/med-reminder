import { z } from "zod";

/** IANA time zone, e.g. "Africa/Cairo". */
export const timezoneSchema = z
  .string()
  .trim()
  .min(1, "Time zone is required")
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Unknown IANA time zone");

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Use at most 128 characters");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));

export const publicUserSchema = z.object({
  id: z.string().min(1),
  email: emailSchema,
  name: z.string().min(1).max(80),
  timezone: timezoneSchema,
  createdAt: z.iso.datetime(),
});

export type PublicUser = z.infer<typeof publicUserSchema>;

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1, "Name is required").max(80, "Use at most 80 characters"),
  timezone: timezoneSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(512),
});

export type RefreshInput = z.infer<typeof refreshSchema>;

export const logoutSchema = refreshSchema;

export type LogoutInput = z.infer<typeof logoutSchema>;

export const updateMeSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    timezone: timezoneSchema.optional(),
    newPassword: passwordSchema.optional(),
    currentPassword: z.string().min(1).max(128).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field")
  .refine(
    (value) => (value.newPassword ? Boolean(value.currentPassword) : true),
    "currentPassword is required to set a new password",
  );

export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const authTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  tokenType: z.literal("Bearer"),
  /** Access token lifetime in seconds. */
  expiresIn: z.number().int().positive(),
});

export type AuthTokens = z.infer<typeof authTokensSchema>;

export const authResponseSchema = z.object({
  user: publicUserSchema,
  tokens: authTokensSchema,
});

export type AuthResponse = z.infer<typeof authResponseSchema>;

/**
 * Cookie-backed browser sessions return the profile only. The access and
 * refresh tokens travel in `httpOnly` cookies and are never exposed to page
 * scripts.
 */
export const sessionResponseSchema = z.object({
  user: publicUserSchema,
});

export type SessionResponse = z.infer<typeof sessionResponseSchema>;

export const accessTokenPayloadSchema = z.object({
  sub: z.string().min(1),
  typ: z.literal("access"),
});

export type AccessTokenPayload = z.infer<typeof accessTokenPayloadSchema>;
