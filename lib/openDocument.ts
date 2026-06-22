import { Linking, Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as Sharing from "expo-sharing";

/** Android FLAG_GRANT_READ_URI_PERMISSION — required for content:// URIs. */
const ANDROID_READ_URI_FLAG = 1;

/**
 * Open a decrypted file from app cache/storage in an external viewer (PDF, image, etc.).
 *
 * Android blocks `file://` URIs in intents (FileUriExposedException). We convert to a
 * content:// URI via FileSystem.getContentUriAsync and launch VIEW with read permission.
 */
export async function openLocalDocument(uri: string, mimeType: string): Promise<void> {
  if (Platform.OS === "android") {
    const contentUri = await FileSystem.getContentUriAsync(uri);
    try {
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: contentUri,
        type: mimeType || "application/octet-stream",
        flags: ANDROID_READ_URI_FLAG,
      });
      return;
    } catch {
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType });
        return;
      }
      throw new Error("No app available to open this document.");
    }
  }

  if (Platform.OS === "ios") {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType });
      return;
    }
    const canOpen = await Linking.canOpenURL(uri);
    if (!canOpen) throw new Error("No app available to open this document.");
    await Linking.openURL(uri);
    return;
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType });
  } else {
    await Linking.openURL(uri);
  }
}

/** Share or save a local decrypted file (uses the system share sheet). */
export async function shareLocalDocument(
  uri: string,
  mimeType: string,
  dialogTitle?: string,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }
  await Sharing.shareAsync(uri, { mimeType, dialogTitle });
}
