/**
 * The scan photo endpoint requires the access token, so the image cannot be
 * rendered by URL alone. On native the image is downloaded into the cache with
 * the auth header; on web it is fetched into an object URL. Neither path ever
 * puts the token in a URL or in a log.
 */
import { Platform } from "react-native";
import { ApiError, type ApiClient } from "./api-client";

export async function loadScanImage(client: ApiClient, scanId: string): Promise<string> {
  const target = client.scanImageTarget(scanId);

  if (Platform.OS === "web") {
    const response = await fetch(target.url, { headers: target.headers });
    if (!response.ok) {
      throw new ApiError(response.status, "IMAGE_UNAVAILABLE", "The photo is no longer available.");
    }
    return URL.createObjectURL(await response.blob());
  }

  const { Directory, File, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.cache, "scan-images");
  directory.create({ idempotent: true, intermediates: true });
  const file = new File(directory, `${scanId.replace(/[^a-zA-Z0-9_-]/g, "")}.jpg`);
  if (file.exists) {
    return file.uri;
  }
  const downloaded = await File.downloadFileAsync(target.url, file, {
    headers: target.headers,
    idempotent: true,
  });
  return downloaded.uri;
}
