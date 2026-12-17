// ─────────────────────────────────────────────────────────────
// Small helper to talk to OUR server (not to Claude directly).
// The API key never comes to the browser: the server holds it.
// ─────────────────────────────────────────────────────────────

/**
 * Call /api/...  and return the JSON answer, or throw an Error with a friendly message.
 * method: "GET" (default without body), "POST" (default with body), "PUT" or "DELETE".
 */
export async function callApi(path, body, method) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method: method || (body ? "POST" : "GET"),
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Cannot reach the JobFit server. Is it still running? (npm start in the terminal)");
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // not JSON — handled below
  }
  if (!res.ok) throw new Error(data?.error || `Server error (${res.status}).`);
  return data;
}
