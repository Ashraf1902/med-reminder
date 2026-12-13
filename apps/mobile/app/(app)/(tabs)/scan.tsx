import { useState } from "react";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Platform, StyleSheet, Text, View } from "react-native";
import { SAFETY_NOTICE } from "@med/shared";
import { Button, Card, Notice, PageHeader, Screen, SectionTitle } from "../../../components/ui";
import { describeError } from "../../../lib/errors";
import { useSession } from "../../../lib/session";
import { colors, spacing, typography } from "../../../lib/theme";

const pickerOptions: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  quality: 0.8,
  allowsMultipleSelection: false,
  exif: false,
};

export default function ScanScreen() {
  const { client } = useSession();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);

  async function pick(source: "camera" | "library") {
    setError(null);
    setPermissionBlocked(false);

    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setPermissionBlocked(true);
          setError("Camera access is off. Turn it on in settings, or choose a photo instead.");
          return;
        }
      }

      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(pickerOptions)
          : await ImagePicker.launchImageLibraryAsync(pickerOptions);

      if (result.canceled) {
        return;
      }
      const asset = result.assets[0];
      if (!asset) {
        return;
      }

      setUploading(true);
      const scan = await client.createScan({
        uri: asset.uri,
        name: asset.fileName ?? `medicine-${Date.now()}.jpg`,
        type: asset.mimeType ?? "image/jpeg",
        file: asset.file,
      });
      router.push(`/review/${scan.id}`);
    } catch (uploadError) {
      setError(describeError(uploadError, "The photo was not uploaded. Try again."));
    } finally {
      setUploading(false);
    }
  }

  async function openSettings() {
    const { Linking } = await import("react-native");
    await Linking.openSettings();
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="Scan"
        title="Read a medicine box"
        subtitle="Photograph the printed side of one box or prescription. The app reads it, you check it, then it saves."
      />

      {error ? (
        <Notice tone="danger" title="Photo not sent">
          {error}
        </Notice>
      ) : null}

      {permissionBlocked ? (
        <Button
          label="Open device settings"
          variant="secondary"
          onPress={() => void openSettings()}
        />
      ) : null}

      <Card>
        <View style={styles.illustration} accessible={false}>
          <View style={styles.boxTop} />
          <View style={styles.boxLines}>
            <View style={styles.lineLong} />
            <View style={styles.lineShort} />
            <View style={styles.lineLong} />
          </View>
        </View>
        <Text style={styles.lead}>Good light, flat box, text in focus.</Text>
        <Text style={styles.body}>
          Keep one medicine in frame. If the photo has several medicines, each one is reviewed on
          its own before saving.
        </Text>
      </Card>

      <View style={styles.actions}>
        {Platform.OS !== "web" ? (
          <Button
            label={uploading ? "Reading the photo…" : "Take a photo"}
            loading={uploading}
            onPress={() => void pick("camera")}
            accessibilityHint="Opens the camera"
          />
        ) : null}
        <Button
          label={
            uploading
              ? "Reading the photo…"
              : Platform.OS === "web"
                ? "Choose a photo"
                : "Choose from gallery"
          }
          variant={Platform.OS === "web" ? "primary" : "secondary"}
          loading={uploading}
          onPress={() => void pick("library")}
          accessibilityHint="Opens the photo library"
        />
        <Button
          label="Type it in by hand"
          variant="ghost"
          onPress={() => router.push("/medicines/new")}
        />
      </View>

      <SectionTitle>Before you start</SectionTitle>
      <Card tone="muted">
        <Text style={styles.small}>
          Use only sample or empty boxes and made-up prescriptions. The photo is stored privately
          for this scan and deleted after you confirm the last medicine, or when the scan expires.
        </Text>
        <Text style={styles.warning}>{SAFETY_NOTICE}</Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  illustration: {
    alignSelf: "center",
    width: 150,
    height: 96,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: "#99f6e4",
    padding: spacing.md,
    gap: spacing.sm,
    justifyContent: "center",
  },
  boxTop: {
    height: 6,
    width: 46,
    borderRadius: 3,
    backgroundColor: colors.primary,
    alignSelf: "center",
  },
  boxLines: { gap: 5 },
  lineLong: { height: 4, borderRadius: 2, backgroundColor: "#5eead4", width: "100%" },
  lineShort: { height: 4, borderRadius: 2, backgroundColor: "#5eead4", width: "64%" },
  lead: { fontSize: typography.body, fontWeight: "800", color: colors.ink, textAlign: "center" },
  body: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted, textAlign: "center" },
  actions: { gap: spacing.md },
  small: { fontSize: typography.small, lineHeight: 22, color: colors.inkMuted },
  warning: {
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.amberInk,
    fontWeight: "600",
  },
});
