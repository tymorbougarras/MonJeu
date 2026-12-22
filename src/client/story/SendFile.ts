/** Whether this device can hand a file to another app: a phone mostly. */
export function canSend(file: File | null): file is File {
  return (
    file !== null &&
    typeof navigator.share === "function" &&
    navigator.canShare?.({ files: [file] }) === true
  );
}

export async function sendFile(file: File, title: string): Promise<void> {
  try {
    await navigator.share({ files: [file], title });
  } catch (e) {
    // Closed without choosing anybody.
    if (!(e instanceof DOMException && e.name === "AbortError")) {
      console.warn("the file was not sent", e);
    }
  }
}
