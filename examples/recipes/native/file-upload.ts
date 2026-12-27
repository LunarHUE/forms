// Upload a file from a plain <form>. `file` reads an empty file input as
// undefined, and `handleFormData` prevents the page load.
import { file, handleFormData, parseForm, text } from "@lunarhue/forms-core/native";

const maxBytes = 5 * 1024 * 1024;

const parseUpload = parseForm({ caption: text(), photo: file() });

async function upload(data: FormData): Promise<void> {
  const { photo } = parseUpload(data);
  if (!photo) throw new Error("Choose a photo");
  if (photo.size > maxBytes) throw new Error("Choose a photo under 5 MB");

  // Leave out Content-Type. The browser sets it with the multipart boundary.
  const response = await fetch("/api/photos", { method: "POST", body: data });
  if (!response.ok) throw new Error("Could not upload the photo");
}

export function enableUpload(form: HTMLFormElement, showError: (error: unknown) => void): void {
  form.addEventListener(
    "submit",
    handleFormData((data) => {
      upload(data).catch(showError);
    }),
  );
}
