import { NextRequest, NextResponse } from "next/server";
import { requestContext } from "@/lib/request-context";
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site")
      return NextResponse.json(
        { error: "Cross-site requests are not allowed." },
        { status: 403 },
      );
    const { user, db } = await requestContext(req);
    if (user.role !== "admin")
      return NextResponse.json(
        { error: "Only admins can upload menu photos." },
        { status: 403 },
      );
    if (!db)
      throw new Error(
        "Image uploads are available in the connected workspace. Existing photos work in demo.",
      );
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 5242880 || file.size === 0)
      throw new Error("Choose a JPG, PNG or WebP photo up to 5 MB.");
    const buffer = new Uint8Array(await file.arrayBuffer());
    let type = "",
      ext = "";
    if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) {
      type = "image/jpeg";
      ext = "jpg";
    } else if (buffer.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10") {
      type = "image/png";
      ext = "png";
    } else if (
      new TextDecoder().decode(buffer.slice(0, 4)) === "RIFF" &&
      new TextDecoder().decode(buffer.slice(8, 12)) === "WEBP"
    ) {
      type = "image/webp";
      ext = "webp";
    } else throw new Error("Choose a valid JPG, PNG or WebP image.");
    const key = `${crypto.randomUUID()}.${ext}`;
    const result = await db.storage
      .from("menu-images")
      .upload(key, buffer, { contentType: type, upsert: false });
    if (result.error) throw new Error(result.error.message);
    return NextResponse.json(
      { url: db.storage.from("menu-images").getPublicUrl(key).data.publicUrl },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Image upload failed.",
      },
      { status: 400 },
    );
  }
}
