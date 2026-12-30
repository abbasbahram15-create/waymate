import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

export type PickSource = "camera" | "library";
export type PickResult =
  | { status: "ok"; uri: string }
  | { status: "cancelled" }
  | { status: "denied" }
  | { status: "error" };

/** Camera exists on phones only; on web the library picker is a plain file input. */
export const CAN_USE_CAMERA = Platform.OS !== "web";

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  quality: 0.7,
  allowsEditing: false,
};

export async function pickDocument(source: PickSource): Promise<PickResult> {
  try {
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return { status: "denied" };
    }
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(OPTIONS)
        : await ImagePicker.launchImageLibraryAsync(OPTIONS);
    if (result.canceled) return { status: "cancelled" };
    const uri = result.assets[0]?.uri;
    return uri ? { status: "ok", uri } : { status: "error" };
  } catch {
    return { status: "error" };
  }
}
