/**
 * Send a Firebase auth email with a link back to this site.
 *
 * Firebase rejects links to addresses missing from its "Authorized domains"
 * list (for example a Netlify preview URL). The email itself is still useful
 * then, so send it again without the link back.
 */
export async function withContinueUrl(path, send) {
  try {
    return await send({ url: window.location.origin + path, handleCodeInApp: false });
  } catch (e) {
    if (e?.code === "auth/unauthorized-continue-uri") return send(undefined);
    throw e;
  }
}
