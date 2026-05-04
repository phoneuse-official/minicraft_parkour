import "server-only";

import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { google, type drive_v3 } from "googleapis";

import type { CompanyId } from "@/config/brand";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";

export type DriveUploadOutcome =
  | {
      status: "disabled";
      reason: string;
    }
  | {
      status: "uploaded";
      driveFileId: string;
      driveWebViewLink: string;
      driveFolderId: string;
      driveUploadedAt: string;
      metadataFileId?: string;
      metadataWebViewLink?: string;
    }
  | {
      status: "failed";
      reason: string;
    };

export type DriveUploadInput = {
  companyId: CompanyId;
  variantId: string;
  filePath: string;
  sourceUrl?: string;
  title?: string;
  caption?: string;
  dmTemplate?: string;
  createdAt?: string;
};

type DriveConfig =
  | {
      enabled: false;
      reason: string;
    }
  | {
      enabled: true;
      rootFolderId: string;
      serviceAccountJsonPath: string;
      shareAnyoneWithLink: boolean;
    };

function truthy(value: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test(value?.trim() ?? "");
}

function getDriveConfig(): DriveConfig {
  if (!truthy(process.env.GOOGLE_DRIVE_UPLOAD_ENABLED)) {
    return {
      enabled: false,
      reason: "Google Drive upload disabled. Set GOOGLE_DRIVE_UPLOAD_ENABLED=true to enable it.",
    };
  }

  const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim();
  const serviceAccountJsonPath = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON?.trim();

  if (!rootFolderId || !serviceAccountJsonPath) {
    throw new Error(
      "Google Drive upload is enabled, but GOOGLE_DRIVE_ROOT_FOLDER_ID or GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON is missing.",
    );
  }

  return {
    enabled: true,
    rootFolderId,
    serviceAccountJsonPath: path.isAbsolute(serviceAccountJsonPath)
      ? serviceAccountJsonPath
      : path.resolve(/*turbopackIgnore: true*/ process.cwd(), serviceAccountJsonPath),
    shareAnyoneWithLink: truthy(process.env.GOOGLE_DRIVE_SHARE_ANYONE_WITH_LINK ?? "true"),
  };
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function formatDateFolder(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function driveErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function getDriveClient(): Promise<drive_v3.Drive> {
  const config = getDriveConfig();
  if (!config.enabled) {
    throw new Error(config.reason);
  }

  await readFile(/*turbopackIgnore: true*/ config.serviceAccountJsonPath, "utf8");
  const auth = new google.auth.GoogleAuth({
    keyFile: config.serviceAccountJsonPath,
    scopes: [DRIVE_SCOPE],
  });
  return google.drive({ version: "v3", auth });
}

export async function ensureDateFolder(
  drive: drive_v3.Drive,
  rootFolderId: string,
  date: Date,
): Promise<string> {
  const folderName = formatDateFolder(date);
  const query = [
    `'${escapeDriveQuery(rootFolderId)}' in parents`,
    `name = '${escapeDriveQuery(folderName)}'`,
    `mimeType = '${FOLDER_MIME_TYPE}'`,
    "trashed = false",
  ].join(" and ");

  const existing = await drive.files.list({
    q: query,
    fields: "files(id, name)",
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  const existingId = existing.data.files?.[0]?.id;
  if (existingId) {
    return existingId;
  }

  const created = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: FOLDER_MIME_TYPE,
      parents: [rootFolderId],
    },
    fields: "id",
    supportsAllDrives: true,
  });
  if (!created.data.id) {
    throw new Error(`Google Drive did not return an id for date folder ${folderName}.`);
  }
  return created.data.id;
}

export async function setAnyoneWithLink(
  drive: drive_v3.Drive,
  fileId: string,
): Promise<void> {
  await drive.permissions.create({
    fileId,
    requestBody: {
      type: "anyone",
      role: "reader",
    },
    supportsAllDrives: true,
  });
}

async function uploadFileToDrive(params: {
  drive: drive_v3.Drive;
  folderId: string;
  filePath: string;
  name: string;
  mimeType: string;
}): Promise<{ id: string; webViewLink: string }> {
  const created = await params.drive.files.create({
    requestBody: {
      name: params.name,
      parents: [params.folderId],
    },
    media: {
      mimeType: params.mimeType,
      body: createReadStream(params.filePath),
    },
    fields: "id, webViewLink",
    supportsAllDrives: true,
  });

  if (!created.data.id || !created.data.webViewLink) {
    throw new Error(`Google Drive upload did not return file metadata for ${params.name}.`);
  }

  return {
    id: created.data.id,
    webViewLink: created.data.webViewLink,
  };
}

export async function uploadMetadataJson(params: {
  drive: drive_v3.Drive;
  folderId: string;
  name: string;
  metadata: unknown;
}): Promise<{ id: string; webViewLink: string }> {
  const created = await params.drive.files.create({
    requestBody: {
      name: params.name,
      parents: [params.folderId],
    },
    media: {
      mimeType: "application/json",
      body: Readable.from([JSON.stringify(params.metadata, null, 2)]),
    },
    fields: "id, webViewLink",
    supportsAllDrives: true,
  });

  if (!created.data.id || !created.data.webViewLink) {
    throw new Error(`Google Drive metadata upload did not return file metadata for ${params.name}.`);
  }

  return {
    id: created.data.id,
    webViewLink: created.data.webViewLink,
  };
}

export async function uploadRenderedVideoToDrive(
  input: DriveUploadInput,
): Promise<DriveUploadOutcome> {
  let config: DriveConfig;
  try {
    config = getDriveConfig();
  } catch (error) {
    return { status: "failed", reason: driveErrorMessage(error) };
  }

  if (!config.enabled) {
    return { status: "disabled", reason: config.reason };
  }

  try {
    const createdAt = input.createdAt ? new Date(input.createdAt) : new Date();
    const timestamp = formatTimestamp(createdAt);
    const safeVariantId = input.variantId.replace(/[^a-zA-Z0-9._-]/g, "-");
    const baseName = `${input.companyId}-${safeVariantId}-${timestamp}`;
    const drive = await getDriveClient();
    const driveFolderId = await ensureDateFolder(drive, config.rootFolderId, createdAt);
    const video = await uploadFileToDrive({
      drive,
      folderId: driveFolderId,
      filePath: input.filePath,
      name: `${baseName}.mp4`,
      mimeType: "video/mp4",
    });

    if (config.shareAnyoneWithLink) {
      await setAnyoneWithLink(drive, video.id);
    }

    const driveUploadedAt = new Date().toISOString();
    const metadata = await uploadMetadataJson({
      drive,
      folderId: driveFolderId,
      name: `${baseName}.json`,
      metadata: {
        companyId: input.companyId,
        variantId: input.variantId,
        sourceUrl: input.sourceUrl,
        title: input.title,
        caption: input.caption,
        dmTemplate: input.dmTemplate,
        localPath: input.filePath,
        createdAt: createdAt.toISOString(),
        driveUploadedAt,
        driveFileId: video.id,
        driveWebViewLink: video.webViewLink,
      },
    });

    if (config.shareAnyoneWithLink) {
      await setAnyoneWithLink(drive, metadata.id);
    }

    return {
      status: "uploaded",
      driveFileId: video.id,
      driveWebViewLink: video.webViewLink,
      driveFolderId,
      driveUploadedAt,
      metadataFileId: metadata.id,
      metadataWebViewLink: metadata.webViewLink,
    };
  } catch (error) {
    return { status: "failed", reason: driveErrorMessage(error) };
  }
}
