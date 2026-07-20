// Handles getting camera or screen-share streams from the browser.
// (No mic capture — this app is visual-only; see docs/ROADMAP.md.)

export async function getBackCameraStream() {
  const preferredConstraints = {
    video: { facingMode: { exact: "environment" }, width: { ideal: 1280 } },
    audio: false
  };

  try {
    return await navigator.mediaDevices.getUserMedia(preferredConstraints);
  } catch (err) {
    // Some devices (e.g. laptops with no rear camera, or exact-mode unsupported)
    // will throw on "exact" — fall back to a looser constraint.
    console.warn("Falling back to non-exact camera constraint:", err.message);
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false
    });
  }
}

export async function getScreenShareStream() {
  return navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false
  });
}
