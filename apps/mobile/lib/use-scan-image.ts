import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useSession } from "./session";
import { loadScanImage } from "./scan-image";
import { describeError } from "./errors";

interface ScanImageState {
  uri: string | null;
  error: string | null;
}

/** Loads the private scan photo with the current access token. */
export function useScanImage(scanId: string | undefined, enabled: boolean): ScanImageState {
  const { client } = useSession();
  const [state, setState] = useState<ScanImageState>({ uri: null, error: null });

  useEffect(() => {
    if (!scanId || !enabled) {
      setState({ uri: null, error: null });
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    void (async () => {
      try {
        const uri = await loadScanImage(client, scanId);
        if (Platform.OS === "web") {
          objectUrl = uri;
        }
        if (!cancelled) {
          setState({ uri, error: null });
        }
      } catch (error) {
        if (!cancelled) {
          setState({ uri: null, error: describeError(error, "The photo could not be loaded.") });
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [client, enabled, scanId]);

  return state;
}
