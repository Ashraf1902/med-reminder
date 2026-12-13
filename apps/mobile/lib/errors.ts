import { ApiError, SessionExpiredError } from "./api-client";

/**
 * One user-facing sentence per failure. The API's own message is used when it
 * is safe to show (validation and conflict messages); transport failures get
 * wording a person can act on.
 */
export function describeError(
  error: unknown,
  fallback = "Something went wrong. Try again.",
): string {
  if (error instanceof SessionExpiredError) {
    return "Your session ended. Sign in again.";
  }
  if (error instanceof ApiError) {
    switch (error.code) {
      case "NETWORK":
        return "Can't reach the server. Check your connection and try again.";
      case "TIMEOUT":
        return "The server took too long. Try again.";
      case "INVALID_RESPONSE":
        return "The app and the server disagree about the data. Update the app and try again.";
      case "FILE_TOO_LARGE":
        return "That photo is over 8 MB. Use a smaller photo or type the medicine in.";
      case "UNSUPPORTED_FILE_TYPE":
        return "Only JPEG and PNG photos are supported.";
      case "SCAN_CONFLICT":
        return "This medicine was already saved from that photo. Refresh the scan.";
      case "OCR_UNAVAILABLE":
        return "Reading the photo is unavailable right now. Type the medicine in instead.";
      case "SCAN_EXPIRED":
        return "This scan expired. Take the photo again.";
      default:
        return error.message;
    }
  }
  return fallback;
}
