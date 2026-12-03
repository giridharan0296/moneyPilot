// ----------------------------------------------------------------------------
// openFile — cross-platform "pick a file and read its contents" helper.
//
// Uses expo-document-picker to launch the OS file browser and
// expo-file-system (File API, legacy reader as fallback) to read it.
//
// Two-tier interface:
//
//   pickFile({ mimeTypes })      → { cancelled, name, readText(), readBase64() }
//     - Returns metadata + LAZY readers. Callers inspect `name` first (e.g.
//       to detect xlsx vs csv), then decide how to decode. This avoids
//       double-picking on platforms where reading is destructive.
//
//   pickTextFile({ mimeTypes })  → { cancelled, name, text }
//     - Thin convenience wrapper over pickFile for plain-text files.
// ----------------------------------------------------------------------------

import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';

// Read with the SDK 57 File API first. The legacy reader parses the path as a
// URI, so a picked file whose name has "#", "%" or "?" (common in bank
// downloads) could not be found and the import failed with "could not open".
// The legacy reader stays as a fallback; both reasons are kept if both fail.
async function readPicked(uri, encoding) {
  try {
    const file = new File(uri);
    return encoding === 'base64' ? await file.base64() : await file.text();
  } catch (first) {
    try {
      return await FileSystem.readAsStringAsync(uri, {
        encoding: encoding === 'base64' ? FileSystem.EncodingType.Base64 : FileSystem.EncodingType.UTF8,
      });
    } catch (second) {
      throw new Error(`${first?.message ?? first} / ${second?.message ?? second}`);
    }
  }
}

// On Android the file is read from the picker's content:// link instead of a
// cached copy. In Expo Go the copy lands in Expo Go's shared cache, outside
// this project's folders, and every read failed with "Missing 'READ'
// permission". `needsFilePath` keeps the copy for readers that need a real
// file path (the payslip PDF extractor).
export async function pickFile({ mimeTypes = ['*/*'], needsFilePath = false } = {}) {
  const picked = await DocumentPicker.getDocumentAsync({
    type: mimeTypes,
    copyToCacheDirectory: needsFilePath || Platform.OS !== 'android',
  });
  if (picked.canceled) return { cancelled: true };
  const asset = picked.assets[0];
  return {
    cancelled: false,
    name: asset.name,
    size: asset.size ?? null,
    // Used to recognise files saved without an extension.
    mimeType: asset.mimeType ?? null,
    // Native ships the URI too — needed by libraries like
    // expo-pdf-text-extract that read directly from a file URI instead
    // of a base64 blob.
    uri: asset.uri,
    readText:   () => readPicked(asset.uri, 'utf8'),
    readBase64: () => readPicked(asset.uri, 'base64'),
  };
}

export async function pickTextFile(opts) {
  const p = await pickFile(opts);
  if (p.cancelled) return { cancelled: true };
  return { cancelled: false, name: p.name, text: await p.readText() };
}

