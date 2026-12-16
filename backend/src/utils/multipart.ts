import path from "path";

export interface ParsedMultipartFile {
  fieldName: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ParsedMultipartResult {
  fields: Record<string, string>;
  file: ParsedMultipartFile | null;
}

/**
 * Parses a raw `multipart/form-data` request buffer into text fields and the first uploaded file.
 */
export function parseMultipartFormData(body: Buffer, contentType: string): ParsedMultipartResult | null {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) return null;

  const boundary = boundaryMatch[1] || boundaryMatch[2];
  if (!boundary) return null;

  const delimiter = Buffer.from(`--${boundary}`);
  const fields: Record<string, string> = {};
  let file: ParsedMultipartFile | null = null;

  let start = body.indexOf(delimiter);
  if (start === -1) return null;

  while (start !== -1) {
    start += delimiter.length;
    if (body.subarray(start, start + 2).equals(Buffer.from("--"))) break;
    if (body.subarray(start, start + 2).equals(Buffer.from("\r\n"))) start += 2;

    const nextBoundary = body.indexOf(delimiter, start);
    if (nextBoundary === -1) break;

    let part = body.subarray(start, nextBoundary);
    if (part.length >= 2 && part.subarray(part.length - 2).equals(Buffer.from("\r\n"))) {
      part = part.subarray(0, part.length - 2);
    }

    const headerEnd = part.indexOf(Buffer.from("\r\n\r\n"));
    if (headerEnd === -1) {
      start = nextBoundary;
      continue;
    }

    const headerText = part.subarray(0, headerEnd).toString("utf8");
    const content = part.subarray(headerEnd + 4);
    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const filenameMatch = headerText.match(/filename="([^"]*)"/i);
    const typeMatch = headerText.match(/content-type:\s*([^\r\n;]+)/i);

    if (nameMatch && nameMatch[1]) {
      const fieldName = nameMatch[1];
      if (filenameMatch && filenameMatch[1] !== undefined) {
        if (!file && content.length > 0) {
          file = {
            fieldName,
            originalName: filenameMatch[1],
            mimeType: (typeMatch?.[1] || "application/octet-stream").trim().toLowerCase(),
            buffer: content
          };
        }
      } else {
        fields[fieldName] = content.toString("utf8");
      }
    }

    start = nextBoundary;
  }

  return { fields, file };
}

/**
 * Validates file signature bytes rather than trusting declared MIME headers or extensions.
 */
export function detectDocumentFormat(buffer: Buffer): { ext: "pdf" | "jpg" | "png"; mime: string } | null {
  if (buffer.length < 5) return null;
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d) {
    return { ext: "pdf", mime: "application/pdf" };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", mime: "image/png" };
  }
  return null;
}

export function sanitizeDisplayFilename(rawName: string, fallbackExt: string): string {
  const base = path.basename(rawName || `document.${fallbackExt}`);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return (cleaned || `document.${fallbackExt}`).slice(0, 255);
}
