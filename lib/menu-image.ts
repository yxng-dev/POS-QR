// Store a bounded rendition so all clients/CDNs serve the same small asset.
export async function prepareMenuImage(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) throw new Error("IMAGE_TYPE");
  if (file.size > 10 * 1024 * 1024) throw new Error("IMAGE_SIZE");
  const bitmap = await createImageBitmap(file);
  try {
    for (const edge of [1280, 960, 720]) {
      const ratio = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("IMAGE_PROCESSING");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", .8));
      canvas.width = canvas.height = 0;
      if (blob && blob.size <= 512 * 1024) {
        const extension = blob.type === "image/webp" ? "webp" : "png";
        return new File([blob], `${crypto.randomUUID()}.${extension}`, { type: blob.type });
      }
    }
    throw new Error("IMAGE_PROCESSING");
  } finally { bitmap.close(); }
}
